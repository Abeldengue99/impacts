import sys
import unicodedata

from pypdf import PdfReader, PdfWriter
from pypdf.generic import (
    ArrayObject,
    DecodedStreamObject,
    DictionaryObject,
    FloatObject,
    IndirectObject,
    NameObject,
)


def pdf_literal(value):
    safe = unicodedata.normalize('NFKD', value).encode('ascii', 'ignore').decode('ascii')
    safe = safe.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')
    return safe[:180]


def main(source_path, output_path, label):
    reader = PdfReader(source_path, strict=False)
    if reader.is_encrypted:
        raise ValueError('O PDF está protegido por palavra-passe.')
    if not reader.pages:
        raise ValueError('O PDF não contém páginas para marcar.')

    writer = PdfWriter(clone_from=reader)
    font_ref = writer._add_object(DictionaryObject({
        NameObject('/Type'): NameObject('/Font'),
        NameObject('/Subtype'): NameObject('/Type1'),
        NameObject('/BaseFont'): NameObject('/Helvetica'),
        NameObject('/Encoding'): NameObject('/WinAnsiEncoding'),
    }))
    opacity_ref = writer._add_object(DictionaryObject({
        NameObject('/Type'): NameObject('/ExtGState'),
        NameObject('/ca'): FloatObject(0.22),
        NameObject('/CA'): FloatObject(0.22),
    }))
    literal = pdf_literal(label)

    for page in writer.pages:
        resources = page.get('/Resources')
        if isinstance(resources, IndirectObject):
            resources = resources.get_object()
        if not isinstance(resources, DictionaryObject):
            resources = DictionaryObject()

        fonts = resources.get('/Font')
        if isinstance(fonts, IndirectObject):
            fonts = fonts.get_object()
        if not isinstance(fonts, DictionaryObject):
            fonts = DictionaryObject()
        fonts[NameObject('/ImpactaWatermarkFont')] = font_ref
        resources[NameObject('/Font')] = fonts

        states = resources.get('/ExtGState')
        if isinstance(states, IndirectObject):
            states = states.get_object()
        if not isinstance(states, DictionaryObject):
            states = DictionaryObject()
        states[NameObject('/ImpactaWatermarkGS')] = opacity_ref
        resources[NameObject('/ExtGState')] = states
        page[NameObject('/Resources')] = resources

        width = float(page.mediabox.width)
        height = float(page.mediabox.height)
        font_size = max(18, min(30, height * 0.045))
        text_width = min(width * 0.78, len(literal) * font_size * 0.52)
        x = max(18, (width - text_width) / 2)
        y = max(24, height * 0.48)
        content = (
            f'q /ImpactaWatermarkGS gs BT /ImpactaWatermarkFont {font_size:.2f} Tf '
            f'0.866 0.5 -0.5 0.866 {x:.2f} {y:.2f} Tm ({literal}) Tj ET Q'
        ).encode('ascii')
        stream = DecodedStreamObject()
        stream.set_data(content)
        stream_ref = writer._add_object(stream)

        previous = page.get('/Contents')
        if isinstance(previous, IndirectObject):
            previous = previous.get_object()
        contents = ArrayObject(list(previous)) if isinstance(previous, ArrayObject) else ArrayObject(
            [previous] if previous is not None else []
        )
        contents.append(stream_ref)
        page[NameObject('/Contents')] = contents

    writer.add_metadata({
        '/Producer': 'Impactaao Material Reader',
        '/Subject': 'Cópia de estudo com marca de água de distribuição',
    })
    with open(output_path, 'wb') as output:
        writer.write(output)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3])
