-- Permite ao processo de validação actualizar apenas os metadados da conversão sem perdas.
GRANT UPDATE (mime_type, size_bytes, sha256)
    ON impacta.media_assets TO impacta_media;
