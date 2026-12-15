/* Centro público de informação, ajuda e documentação da Impactaao. */
(function () {
  'use strict';

  const CONTACT = 'impactaa2025@gmail.com';
  const CONTACT_URL = 'mailto:' + CONTACT;
  const VERSION = '3.3.78';
  const UPDATED_AT = '2026-11-13T12:00:00Z';
  const currentLocale = function () {
    return ['pt-AO', 'en', 'fr'].includes(window.I18n?.currentLang) ? window.I18n.currentLang : 'pt-AO';
  };
  const formatUpdatedDate = function (value = UPDATED_AT) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(currentLocale(), { dateStyle: 'long', timeZone: 'Africa/Luanda' }).format(date);
  };
  const managedPages = new Map();
  let managedPagesRequest = null;
  let managedPagesLoadedAt = 0;

  const SECTIONS = [
    { key: 'privacy', label: 'Privacidade', type: 'Transparência', summary: 'Como a Impactaao recolhe, utiliza, guarda e protege os dados pessoais.' },
    { key: 'terms', label: 'Termos de utilização', type: 'Regras da plataforma', summary: 'Condições de acesso, participação, conteúdos e responsabilidades.' },
    { key: 'cookies', label: 'Cookies e armazenamento', type: 'Preferências', summary: 'O que fica guardado no navegador e como funciona a utilização offline.' },
    { key: 'help', label: 'Ajuda e perguntas frequentes', type: 'Ajuda', summary: 'Respostas rápidas sobre conta, publicações, comunidades e materiais.' },
    { key: 'manuals', label: 'Manuais e documentação', type: 'Recomendado', summary: 'Guias passo a passo para estudantes, docentes e responsáveis.' },
    { key: 'technical', label: 'Informações técnicas', type: 'Recomendado', summary: 'Tecnologias, compatibilidade, integrações e requisitos da Impactaao.' },
    { key: 'support', label: 'Suporte técnico', type: 'Contacto', summary: 'Como comunicar erros, dificuldades de acesso e problemas técnicos.' },
    { key: 'developer', label: 'Sobre a Impactaao', type: 'Projecto', summary: 'Conhece a plataforma, a sua origem e quem a desenvolve.' }
  ];

  const PAGES = {
    privacy: {
      title: 'Privacidade',
      summary: 'A Impactaao trata os dados necessários para criar contas, manter a comunidade e proteger o serviço.',
      body: [
        '<section><h4>Contacto de privacidade</h4><p>A Impactaao é um projecto desenvolvido em Huambo, Angola. Para pedidos sobre privacidade e tratamento de dados, contacta Abel Tabela Dengue, responsável pelo projecto, através de <a href="mailto:impactaa2025@gmail.com">impactaa2025@gmail.com</a>.</p></section>',
        '<section><h4>Dados que podem ser tratados</h4><ul><li>Na inscrição: nome, nome de utilizador, email, tipo de conta e, opcionalmente, morada.</li><li>No perfil: fotografia, biografia, instituição, curso, ano académico, cidade, país e ligações que decidas acrescentar.</li><li>Na utilização: publicações, comentários, reacções, comunidades, mensagens, anexos, métricas de leitura, transferência e cópias offline de materiais, preferências e pedidos de suporte.</li><li>Dados técnicos mínimos para autenticação, segurança e funcionamento da aplicação.</li></ul><p>A palavra-passe é guardada como hash Argon2id, não como texto legível.</p></section>',
        '<section><h4>Para que usamos os dados</h4><p>Usamos os dados para criar e proteger a conta, confirmar o email, recuperar o acesso, mostrar o perfil e os conteúdos conforme a visibilidade escolhida, disponibilizar mensagens e comunidades, processar ficheiros, contar interacções e investigar abuso ou falhas técnicas.</p></section>',
        '<section><h4>Visibilidade e partilha</h4><p>Uma publicação pode ser pública, limitada à comunidade, aos seguidores ou privada, conforme as opções disponíveis. O conteúdo partilhado numa comunidade ou conversa fica visível aos participantes autorizados. Não publiques palavras-passe, dados bancários ou informação pessoal sensível em publicações ou mensagens.</p><p>Os dados podem ser processados pelo servidor e pelos serviços técnicos necessários. O servidor de email é configurado pelo operador; a localização do alojamento e do armazenamento de ficheiros depende da instalação activa. A Impactaao não identificou ferramentas de publicidade ou análise de audiência no código actual.</p></section>',
        '<section><h4>Armazenamento e conservação</h4><p>O navegador guarda preferências, pesquisas recentes e cópias dos ficheiros para leitura sem ligação. A lista dos materiais da biblioteca fica associada à conta no servidor; ao entrar noutro dispositivo e abrir a biblioteca com internet, as cópias são transferidas para esse dispositivo. Os dados da conta e da comunidade ficam na base de dados configurada pelo operador.</p><p>Conservamos os dados da conta enquanto estiver activa. Após um pedido de encerramento, os dados são removidos ou anonimizados quando possível, excepto quando sejam necessários para segurança, prevenção de abuso, resolução de litígios ou obrigações legais. Cópias de segurança podem reter cópias temporárias durante o ciclo de retenção do alojamento; podes pedir informação sobre a configuração activa através do contacto de privacidade.</p></section>',
        '<section><h4>Os teus pedidos</h4><p>Podes pedir acesso, correcção, actualização, oposição ou eliminação dos teus dados através do email acima. Inclui o nome de utilizador e descreve o pedido; poderemos confirmar que és titular da conta antes de agir. A eliminação de uma publicação pode não remover imediatamente registos técnicos ou cópias de segurança.</p><p>Se fores menor, utiliza a plataforma com autorização e acompanhamento do teu encarregado de educação.</p></section>',
        '<section><h4>Segurança e enquadramento</h4><p>Aplicamos controlos de acesso e medidas técnicas no serviço, mas nenhum sistema ligado à Internet pode garantir risco zero. Esta informação foi preparada tendo em conta a <a href="https://apd.ao/fotos/frontend_1/editor2/110617_lei_22-11_de_17_junho-proteccao_dados_pessoais.pdf" target="_blank" rel="noopener noreferrer">Lei n.º 22/11</a> e a <a href="https://inacom.gov.ao/wp-content/uploads/2025/08/LCSSI.pdf" target="_blank" rel="noopener noreferrer">Lei n.º 23/11</a>. A proposta de revisão da Lei n.º 22/11 esteve em consulta pública; não é apresentada aqui como lei aprovada.</p></section>'
      ].join('')
    },
    terms: {
      title: 'Termos de utilização',
      summary: 'Ao criares uma conta ou utilizares a Impactaao, comprometes-te a respeitar estas regras.',
      body: [
        '<section><h4>O serviço</h4><p>A Impactaao é uma plataforma para aprender, partilhar conteúdos e conversar em comunidade. Algumas funções podem estar em evolução, manutenção ou indisponíveis em determinadas instalações. Não é garantida disponibilidade ininterrupta.</p></section>',
        '<section><h4>Conta e participação</h4><ul><li>Usa dados verdadeiros e mantém o acesso à tua conta protegido.</li><li>Não te faças passar por outra pessoa, instituição ou responsável.</li><li>Respeita os outros membros; não publiques ameaças, assédio, fraude, spam, malware ou conteúdo ilegal.</li><li>Não recolhas nem publiques dados pessoais de outra pessoa sem autorização.</li><li>Se fores menor, utiliza a plataforma com autorização e acompanhamento do teu encarregado de educação.</li></ul></section>',
        '<section><h4>Autoria e materiais</h4><p>És responsável pelos direitos dos materiais que publicas. Partilha apenas ficheiros que criaste, que tens autorização para distribuir ou que tenham uma licença que permita essa utilização. Quando souberes, indica o autor original, a fonte e a licença.</p><p>Quem envia um ficheiro é o publicador, mas isso não significa que seja o autor. A Impactaao não presume autoria apenas pelo nome de quem publicou. Mantém as referências e os créditos originais sempre que descarregues ou voltes a partilhar um material.</p><p>Continuas titular dos direitos do teu conteúdo. Ao publicar, autorizas a Impactaao a alojá-lo, reproduzi-lo tecnicamente e mostrá-lo às pessoas que autorizaste, apenas para prestar e proteger as funcionalidades da plataforma.</p></section>',
        '<section><h4>Moderação e denúncias</h4><p>A Impactaao pode ocultar conteúdos, limitar funcionalidades ou suspender contas quando necessário para proteger a comunidade, investigar uma denúncia ou cumprir a lei. Para comunicar violação de direitos, abuso ou conteúdo perigoso, envia o link e uma descrição para <a href="' + CONTACT_URL + '">' + CONTACT + '</a>.</p></section>',
        '<section><h4>Mensagens e utilização segura</h4><p>As mensagens destinam-se aos participantes da conversa, mas não devem ser usadas para enviar informação que exija sigilo absoluto. Não partilhes palavras-passe, dados bancários ou documentos de identidade em conversas.</p></section>',
        '<section><h4>Alterações e contacto</h4><p>Podemos actualizar estes termos para reflectir mudanças no serviço ou na lei. A versão e a data de actualização ficam indicadas nesta área. Para dúvidas, pedidos de encerramento de conta ou reclamações, contacta <a href="' + CONTACT_URL + '">' + CONTACT + '</a>.</p></section>'
      ].join('')
    },
    cookies: {
      title: 'Cookies e armazenamento',
      summary: 'A Impactaao usa um cookie de sessão para manter a autenticação. Não foram identificados cookies de publicidade ou análise de audiência.',
      body: [
        '<section><h4>Cookie de autenticação</h4><p>Quando inicias sessão, o servidor cria o cookie estritamente necessário <code>impacta_session</code>, limitado aos pedidos da API. É <code>HttpOnly</code> e usa <code>SameSite=Lax</code>; em produção também recebe o atributo <code>Secure</code>. Sem a opção “manter sessão”, a sessão no servidor expira após 12 horas. Com essa opção, o cookie pode durar até 30 dias. Terminar sessão revoga a sessão.</p></section>',
        '<section><h4>Cookies de publicidade e serviços externos</h4><p>Na revisão do código actual não encontrámos cookies de publicidade, etiquetas de analytics ou ferramentas de análise de audiência. Assim, esta versão não usa cookies não essenciais que necessitem de uma preferência de publicidade. A página carrega fontes do Google Fonts; esse pedido liga o navegador ao serviço Google Fonts e pode transmitir dados técnicos da ligação, como o endereço IP.</p></section>',
        '<section><h4>Armazenamento do navegador</h4><ul><li><strong>Local Storage:</strong> idioma escolhido, pesquisas recentes, estado de avisos e identificação necessária à biblioteca offline.</li><li><strong>Session Storage:</strong> estado temporário de navegação e retorno após autenticação.</li><li><strong>IndexedDB:</strong> cópias locais dos ficheiros que guardaste para leitura offline; a lista da biblioteca fica sincronizada com a tua conta.</li><li><strong>Cache Storage e Service Worker:</strong> ficheiros da aplicação para acelerar a abertura e disponibilizar a estrutura da PWA.</li></ul><p>O cookie de autenticação é diferente destes mecanismos de armazenamento local. Se limpares os dados do navegador, poderás terminar a sessão e remover as cópias locais. A lista continua associada à conta; entra com internet e abre a biblioteca para voltar a descarregar os materiais.</p></section>',
        '<section><h4>Como gerir</h4><p>Podes bloquear ou limpar o armazenamento nas definições do navegador. A Impactaao precisa de armazenamento local para preservar preferências e materiais que pediste para guardar offline; se o bloqueares, essas funções podem deixar de funcionar. Se no futuro forem introduzidas ferramentas de análise ou publicidade, esta política e os controlos de preferência devem ser actualizados antes de serem activadas.</p></section>'
      ].join('')
    },
    help: {
      title: 'Ajuda e perguntas frequentes',
      summary: 'Pesquisa as respostas ou abre uma pergunta para ver os passos.',
      body: [
        '<div class="impacta-info-faq"><label class="impacta-info-search"><span>Pesquisar nas perguntas</span><input type="search" data-info-faq-search placeholder="Ex.: recuperar conta, material offline" autocomplete="off"></label><p class="impacta-info-empty" data-info-faq-empty hidden>Não encontrámos uma resposta com esses termos. Contacta o suporte.</p>',
        '<details data-faq-item><summary>Como crio e confirmo a minha conta?</summary><p>Preenche nome, nome de utilizador, email e tipo de conta. A morada é opcional. Cria uma palavra-passe forte e confirma o email através da mensagem recebida. Se não chegar, verifica o spam e usa a opção de reenviar confirmação.</p></details>',
        '<details data-faq-item><summary>Esqueci-me da palavra-passe. O que faço?</summary><p>Na página de entrada, usa a opção de recuperação, indica o email da conta e segue a ligação recebida. Se a mensagem não chegar, verifica o spam ou tenta novamente mais tarde.</p></details>',
        '<details data-faq-item><summary>Como altero a visibilidade de uma publicação?</summary><p>Ao criar ou editar uma publicação, escolhe o público disponível para esse conteúdo. Uma publicação pública pode ser vista fora da tua comunidade; confirma a opção antes de publicar.</p></details>',
        '<details data-faq-item><summary>Como partilho um material de estudo com créditos?</summary><p>Antes de enviar, confirma que tens autorização para distribuir o ficheiro. Inclui autor, fonte e licença quando forem conhecidos. O perfil que publicou o ficheiro pode não ser o autor original.</p></details>',
        '<details data-faq-item><summary>Como guardo um material para ler offline?</summary><p>Abre o cartão do material enquanto tens ligação e escolhe Guardar offline. Depois de guardares o material, a lista fica associada à tua conta. Noutro dispositivo, entra com internet e abre a biblioteca para descarregar automaticamente uma cópia local; depois podes ler sem rede.</p></details>',
        '<details data-faq-item><summary>Como comunico um erro ou conteúdo inadequado?</summary><p>Envia um email para <a href="' + CONTACT_URL + '">' + CONTACT + '</a> com o nome de utilizador, a página, os passos que fizeste e uma captura de ecrã sem dados sensíveis. Para denunciar conteúdo, inclui o link e explica o motivo.</p></details>',
        '<details data-faq-item><summary>Como peço a correcção ou eliminação dos meus dados?</summary><p>Contacta <a href="' + CONTACT_URL + '">' + CONTACT + '</a> a partir do email associado à conta. Indica o nome de utilizador e descreve o pedido para podermos localizar os dados correctos.</p></details>',
        '<details data-faq-item><summary>A biblioteca offline sincroniza com outro dispositivo?</summary><p>Sim. A lista dos materiais fica associada à tua conta. No novo dispositivo, entra com internet e abre a biblioteca para descarregar as cópias locais; depois podes aceder-lhes sem rede nesse dispositivo.</p></details>',
        '<p class="impacta-info-inline-contact">Ainda precisas de ajuda? <a href="' + CONTACT_URL + '">Contactar suporte técnico</a>.</p></div>'
      ].join('')
    },
    manuals: {
      title: 'Manuais e documentação',
      summary: 'Guias práticos para os diferentes perfis da comunidade.',
      body: [
        '<p class="impacta-info-note">Abre um guia para ver os passos. Podes guardar uma cópia de texto desta página pelo botão no topo.</p>',
        '<details><summary>Guia do estudante</summary><ol><li>Cria a conta e confirma o email.</li><li>Completa o perfil apenas com os dados que queres partilhar.</li><li>Segue temas ou entra em comunidades relacionadas com o teu curso.</li><li>Publica dúvidas com contexto e sem expor dados pessoais.</li><li>Ao partilhar documentos, indica a fonte e respeita os direitos de autor.</li><li>Para estudar sem rede, guarda previamente o material na biblioteca offline do mesmo dispositivo.</li></ol></details>',
        '<details><summary>Guia do docente ou criador</summary><ol><li>Identifica claramente o tema, o objectivo e o público do conteúdo.</li><li>Se publicares material de terceiros, indica autor, origem e licença.</li><li>Escolhe a visibilidade adequada e verifica anexos antes de publicar.</li><li>Não publiques listas de alunos, notas ou dados pessoais sem autorização.</li><li>Usa a área de comentários e mensagens para orientar, sem substituir canais institucionais de avaliação.</li></ol></details>',
        '<details><summary>Guia de administração e moderação</summary><ol><li>Usa uma conta autorizada e mantém as credenciais administrativas privadas.</li><li>Verifica a denúncia e o contexto antes de tomar uma decisão.</li><li>Regista a razão da acção e comunica a decisão de forma clara.</li><li>Não acedas a dados de membros sem necessidade operacional.</li></ol><p>A área de administração desta versão ainda está identificada no código como demonstração; a gestão real de contas e denúncias depende da ligação das APIs administrativas.</p></details>',
        '<section><h4>Regras para ficheiros de estudo</h4><p>Confirma a origem do material, preserva os créditos e não uses a marca de água de transferência para afirmar autoria. A marca identifica uma cópia obtida através da Impactaao ou o membro que a descarregou; não substitui a licença nem os créditos do autor.</p></section>'
      ].join('')
    },
    technical: {
      title: 'Informações técnicas',
      summary: 'Resumo das tecnologias e dos requisitos da versão web da Impactaao.',
      body: [
        '<section><h4>Arquitectura</h4><ul><li>Interface web em HTML, CSS e JavaScript, organizada como aplicação de página única.</li><li>API em Node.js e Express.</li><li>Base de dados PostgreSQL.</li><li>Palavras-passe protegidas com Argon2id e autenticação por tokens.</li><li>Service Worker e manifesto PWA para instalar a aplicação e guardar a estrutura estática em cache.</li></ul></section>',
        '<section><h4>Ficheiros e processamento</h4><p>O backend tem processamento de media e configuração de armazenamento local, S3 ou R2. O destino efectivo depende da configuração do servidor. O processamento de áudio/vídeo usa FFmpeg/FFprobe quando instalado. A marca de água de PDF usa Python com pypdf.</p></section>',
        '<section><h4>Compatibilidade e ligação</h4><p>Usa uma versão recente de Chrome, Edge, Firefox ou Safari, com JavaScript e armazenamento local activados. É necessária ligação para autenticação, mensagens e sincronização. A leitura offline limita-se aos materiais guardados previamente no mesmo navegador. Instalar a PWA requer um contexto seguro, normalmente HTTPS ou localhost.</p></section>',
        '<section><h4>Serviços externos</h4><p>O projecto carrega fontes através do Google Fonts. O email de confirmação e recuperação usa SMTP configurado pelo operador. Não há um fornecedor de alojamento cloud fixo no código: a instalação escolhe a base de dados, o servidor e o armazenamento de ficheiros.</p></section>',
        '<section><h4>Estado desta versão</h4><p>Identificador de cache da PWA: <strong>' + VERSION + '</strong>. Algumas áreas administrativas permanecem em demonstração e podem ainda não estar ligadas a operações reais. A configuração de produção deve definir alojamento, cópias de segurança, retenção de logs, SMTP e origem permitida para a API.</p></section>'
      ].join('')
    },
    support: {
      title: 'Suporte técnico',
      summary: 'A equipa de suporte recebe pedidos pelo email oficial da Impactaao.',
      body: [
        '<section class="impacta-info-support-card"><p class="impacta-info-kicker">CONTACTO OFICIAL</p><h4><a href="' + CONTACT_URL + '">' + CONTACT + '</a></h4><p>Localidade: Huambo, Angola. O email abre a aplicação de correio configurada no teu dispositivo.</p><a class="impacta-info-primary" href="' + CONTACT_URL + '?subject=Suporte%20t%C3%A9cnico%20%7C%20Impactaao&amp;body=Nome%20de%20utilizador%3A%0AEmail%20da%20conta%3A%0ADispositivo%20e%20navegador%3A%0AP%C3%A1gina%20onde%20ocorreu%3A%0APassos%20para%20reproduzir%3A%0AResultado%20esperado%3A%0AResultado%20obtido%3A%0A">Preparar pedido de suporte</a></section>',
        '<section><h4>Para podermos ajudar mais depressa</h4><ul><li>Descreve o que estavas a tentar fazer.</li><li>Indica dispositivo, navegador e página.</li><li>Lista os passos antes do erro e a hora aproximada.</li><li>Se anexares uma imagem, oculta emails, documentos e dados de outras pessoas.</li><li>Nunca envies palavras-passe, códigos de confirmação ou dados bancários.</li></ul></section>',
        '<section><h4>Privacidade, direitos de autor e segurança</h4><p>Para pedidos de dados pessoais, conteúdo copiado, assédio ou vulnerabilidade, usa o mesmo contacto e indica claramente a categoria no assunto.</p></section>'
      ].join('')
    },
    developer: {
      title: 'Sobre a Impactaao',
      summary: 'Uma plataforma de aprendizagem em comunidade, desenvolvida em Huambo, Angola.',
      body: [
        '<section class="impacta-info-developer"><img src="../assets/images/abel-tabela-dengue.png" alt="Retrato profissional de Abel Tabela Dengue" loading="lazy"><div><p class="impacta-info-kicker">DESENVOLVIMENTO DA IMPACTAAO</p><h4>Abel Tabela Dengue</h4><p>Profissional de Tecnologias de Informação e desenvolvedor Full Stack, com trabalho em aplicações frontend e backend, bases de dados, análise de dados, segurança da informação e soluções digitais.</p><p>O currículo indica formação em Engenharia Informática, ramo de Sistemas, no ISP EKUIKUI II, e experiência em desenvolvimento na Laksanti Investments, estratégia e cofundação na Nexalab, formação de informática e operações digitais.</p><a class="impacta-info-primary" href="https://www.linkedin.com/in/abeldengue/" target="_blank" rel="noopener noreferrer">Ver perfil oficial no LinkedIn</a></div></section>',
        '<section><h4>Sobre a Impactaao</h4><p>A Impactaao é uma plataforma de aprendizagem em comunidade para publicar ideias e materiais, acompanhar temas e aproximar estudantes, docentes e criadores. O projecto é desenvolvido a partir de Huambo, Angola.</p><p>Contacto do projecto: <a href="' + CONTACT_URL + '">' + CONTACT + '</a>.</p></section>',
        '<p class="impacta-info-note">O perfil apresenta informação profissional fornecida pelo desenvolvedor. Os contactos pessoais que constam no currículo não são publicados nesta página.</p>'
      ].join('')
    }
  };

  function renderHome() {
    return '<section class="impacta-info-home" data-info-home aria-labelledby="impacta-info-heading"><div class="impacta-info-grid">' +
      SECTIONS.map(function (item, index) {
        return '<button type="button" class="impacta-info-card" data-info-section="' + item.key + '"><span class="impacta-info-card__meta">' + String(index + 1).padStart(2, '0') + ' <span>' + item.type + '</span></span><strong>' + item.label + '</strong><span class="impacta-info-card__summary">' + item.summary + '</span><span class="impacta-info-card__action">Abrir informação <span aria-hidden="true">→</span></span></button>';
      }).join('') +
      '</div><p class="impacta-info-home__contact">Não encontraste o que procuras? <a href="' + CONTACT_URL + '">Fala com o suporte</a>.</p></section>';
  }

  function renderCenter(isPublic) {
    const close = isPublic
      ? '<a class="impacta-info-close" href="index.html" aria-label="Voltar à Impactaao">Voltar à Impactaao</a>'
      : '<button class="impacta-info-close" type="button" data-info-close aria-label="Fechar informações">Fechar</button>';
    const brand = isPublic
      ? '<a class="impacta-info-brand" href="index.html">IMPACTAAO</a>'
      : '<span class="impacta-info-brand">IMPACTAAO</span>';
    return '<div class="impacta-info-center" data-info-root lang="' + currentLocale() + '">' +
      '<div class="impacta-info-top">' + brand + '<label class="impacta-info-language"><span>Idioma</span><select data-info-language aria-label="Idioma"><option value="pt-AO"' + (currentLocale() === 'pt-AO' ? ' selected' : '') + '>Português (Angola)</option><option value="en"' + (currentLocale() === 'en' ? ' selected' : '') + '>English</option><option value="fr"' + (currentLocale() === 'fr' ? ' selected' : '') + '>Français</option></select></label>' + close + '</div>' +
      '<header class="impacta-info-hero"><p class="impacta-info-kicker">CENTRO DE APOIO E TRANSPARÊNCIA</p><h1 id="impacta-info-heading">Informações e ajuda</h1><p>Políticas claras, respostas práticas e documentação para usar a Impactaao com confiança.</p><span class="impacta-info-updated">Actualizado em <time data-info-updated="' + UPDATED_AT + '">' + formatUpdatedDate() + '</time></span></header>' +
      renderHome() +
      '<section class="impacta-info-detail" data-info-detail tabindex="-1" hidden aria-live="polite"></section>' +
      '<footer class="impacta-info-footer"><span>Impactaao · Huambo, Angola</span><a href="' + CONTACT_URL + '">' + CONTACT + '</a></footer>' +
      '</div>';
  }

  function findRoot() {
    return document.querySelector('#info-modal [data-info-root]') || document.querySelector('.impacta-info-public [data-info-root]');
  }

  function syncPublicMetadata() {
    if (!document.body.classList.contains('impacta-info-public-page')) return;
    const requested = new URLSearchParams(window.location.search).get('section');
    const key = findRoot()?.dataset.activeSection || requested;
    const page = key ? managedPages.get(key) || PAGES[key] : null;
    const isManaged = Boolean(key && managedPages.has(key));
    const sourceTitle = page?.title || 'Informações e ajuda';
    const sourceDescription = page?.summary || 'Consulta a privacidade, os termos, a ajuda e as informações da plataforma Impactaao.';
    const title = isManaged ? sourceTitle : window.I18n?.translateText(sourceTitle) || sourceTitle;
    const description = isManaged ? sourceDescription : window.I18n?.translateText(sourceDescription) || sourceDescription;
    document.title = title + ' | Impactaao';
    const metaValues = [
      ['meta[name="description"]', description], ['meta[property="og:title"]', document.title],
      ['meta[property="og:description"]', description], ['meta[name="twitter:title"]', document.title],
      ['meta[name="twitter:description"]', description]
    ];
    metaValues.forEach(function ([selector, value]) {
      const meta = document.querySelector(selector);
      if (meta) meta.content = value;
    });
  }

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, function (character) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character];
    });
  }

  function renderManagedBody(page) {
    const paragraphs = String(page.body || '').split(/\n\s*\n+/).map(function (block) {
      return block.trim();
    }).filter(Boolean).map(function (block) {
      if (block.startsWith('## ')) return '<section><h4>' + escapeHTML(block.slice(3).trim()) + '</h4></section>';
      return '<p>' + escapeHTML(block).replace(/\n/g, '<br>') + '</p>';
    }).join('');
    const questions = Array.isArray(page.faqItems) ? page.faqItems : [];
    const faq = questions.length
      ? '<div class="impacta-info-faq"><label class="impacta-info-search"><span>Pesquisar nas perguntas</span><input type="search" data-info-faq-search placeholder="Ex.: recuperar conta, material offline" autocomplete="off"></label><p class="impacta-info-empty" data-info-faq-empty hidden>Não encontrámos uma resposta com esses termos. Contacta o suporte.</p>' +
        questions.map(function (item) {
          return '<details data-faq-item><summary>' + escapeHTML(item.question) + '</summary><p>' + escapeHTML(item.answer).replace(/\n/g, '<br>') + '</p></details>';
        }).join('') + '<p class="impacta-info-inline-contact">Ainda precisas de ajuda? <a href="' + CONTACT_URL + '">Contactar suporte técnico</a>.</p></div>'
      : '';
    return paragraphs + faq;
  }

  function loadManagedPages(force = false) {
    if (managedPagesRequest) return managedPagesRequest;
    if (!force && managedPagesLoadedAt && Date.now() - managedPagesLoadedAt < 30_000) return Promise.resolve();
    if (!window.ImpactaApi?.getInformationPages) return Promise.resolve();
    managedPagesRequest = window.ImpactaApi.getInformationPages().then(function (result) {
      managedPages.clear();
      (result?.pages || []).forEach(function (page) {
        if (PAGES[page.slug] && typeof page.title === 'string') managedPages.set(page.slug, page);
      });
      managedPagesLoadedAt = Date.now();
    }).catch(function () {
      // Mantém o conteúdo incorporado para que a página de ajuda continue acessível durante uma falha da API.
      managedPagesRequest = null;
      managedPagesLoadedAt = 0;
    });
    managedPagesRequest.finally(function () { managedPagesRequest = null; });
    return managedPagesRequest;
  }

  function showHome() {
    const root = findRoot();
    if (!root) return;
    root.querySelector('[data-info-home]').hidden = false;
    root.querySelector('[data-info-detail]').hidden = true;
    root.closest('.impacta-info-sheet, .impacta-info-public')?.scrollTo({ top: 0, behavior: 'smooth' });
    root.querySelector('[data-info-home] [data-info-section]')?.focus();
  }

  function openSection(key) {
    const page = managedPages.get(key) || PAGES[key];
    const root = findRoot();
    if (!root || !page) return showHome();
    const isManaged = managedPages.has(key);
    const updatedAt = page.updatedAt || UPDATED_AT;
    const updated = formatUpdatedDate(updatedAt);
    const home = root.querySelector('[data-info-home]');
    const detail = root.querySelector('[data-info-detail]');
    home.hidden = true;
    detail.hidden = false;
    detail.innerHTML = '<div class="impacta-info-detail__top"><button type="button" class="impacta-info-back" data-info-back>← Todas as informações</button><div class="impacta-info-tools"><button type="button" data-info-save>Guardar cópia</button><button type="button" data-info-print>Imprimir</button></div></div><header class="impacta-info-detail__header"><p class="impacta-info-kicker">IMPACTAAO / ' + escapeHTML(updated.toLocaleUpperCase(currentLocale())) + '</p><h3' + (isManaged ? ' data-translate-ignore' : '') + '>' + escapeHTML(page.title) + '</h3><p' + (isManaged ? ' data-translate-ignore' : '') + '>' + escapeHTML(page.summary || '') + '</p></header><div class="impacta-info-detail__body" data-translate-ignore>' + (isManaged ? renderManagedBody(page) : page.body) + '</div><div class="impacta-info-detail__bottom"><span>Informação da Impactaao · <time data-info-updated="' + escapeHTML(updatedAt) + '">' + escapeHTML(updated) + '</time></span><a href="' + CONTACT_URL + '">Dúvidas? Contactar suporte</a></div>';
    root.dataset.activeSection = key;
    detail.focus({ preventScroll: true });
    root.closest('.impacta-info-sheet, .impacta-info-public')?.scrollTo({ top: 0, behavior: 'smooth' });
    syncPublicMetadata();
  }

  function saveCopy() {
    const root = findRoot();
    const detail = root?.querySelector('[data-info-detail]');
    if (!detail) return;
    const title = detail.querySelector('h3')?.textContent || 'Informacao Impactaao';
    const copy = detail.querySelector('.impacta-info-detail__body')?.cloneNode(true);
    copy?.querySelectorAll('details').forEach(function (item) { item.open = true; });
    const text = title + '\n\n' + (copy?.innerText || '');
    const file = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-') + '-impactaao.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function printCopy() {
    const root = findRoot();
    const detail = root?.querySelector('[data-info-detail]');
    const body = detail?.querySelector('.impacta-info-detail__body');
    if (!detail || !body) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    const title = detail.querySelector('h3')?.textContent || 'Informação da Impactaao';
    const safeTitle = escapeHTML(title);
    const printable = body.cloneNode(true);
    printable.querySelectorAll('details').forEach(function (item) { item.open = true; });
    printWindow.opener = null;
    printWindow.document.open();
    printWindow.document.write('<!doctype html><html lang="' + currentLocale() + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' + safeTitle + ' | Impactaao</title><style>body{max-width:820px;margin:40px auto;padding:0 24px;color:#272344;font:15px/1.7 Arial,sans-serif}h1{font-size:28px}h2,h3,h4{color:#312b59}a{color:#5143c8}section,details{break-inside:avoid;margin:18px 0;padding:14px;border:1px solid #e6e2f2;border-radius:10px}li{margin:5px 0}.mark{color:#777}</style></head><body><p class="mark">IMPACTAAO · ' + escapeHTML(formatUpdatedDate()) + '</p><h1>' + safeTitle + '</h1>' + printable.innerHTML + '<p class="mark">Contacto: ' + CONTACT + '</p></body></html>');
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(function () { printWindow.print(); }, 250);
  }

  function filterFaq(input) {
    const box = input.closest('.impacta-info-faq');
    if (!box) return;
    const normalize = function (value) {
      return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase(currentLocale());
    };
    const query = normalize(input.value);
    let visible = 0;
    box.querySelectorAll('[data-faq-item]').forEach(function (item) {
      const match = !query || normalize(item.textContent).includes(query);
      item.hidden = !match;
      if (match) visible += 1;
    });
    const empty = box.querySelector('[data-info-faq-empty]');
    if (empty) empty.hidden = visible > 0;
  }

  document.addEventListener('click', function (event) {
    const section = event.target.closest('[data-info-section]');
    if (section && section.closest('[data-info-root]')) {
      const key = section.dataset.infoSection;
      openSection(key);
      void loadManagedPages(true).then(function () {
        if (findRoot()?.dataset.activeSection === key) openSection(key);
      });
      return;
    }
    if (event.target.closest('[data-info-back]')) {
      showHome();
      return;
    }
    if (event.target.closest('[data-info-save]')) {
      saveCopy();
      return;
    }
    if (event.target.closest('[data-info-print]')) {
      printCopy();
    }
  });

  document.addEventListener('input', function (event) {
    if (event.target.matches('[data-info-faq-search]')) filterFaq(event.target);
  });

  document.addEventListener('change', function (event) {
    if (event.target.matches('[data-info-language]')) window.I18n?.setLanguage(event.target.value);
  });

  window.addEventListener('impacta:langchange', function () {
    syncPublicMetadata();
    document.querySelectorAll('[data-info-root]').forEach(function (root) {
      root.lang = currentLocale();
      root.querySelectorAll('[data-info-language]').forEach(function (select) { select.value = currentLocale(); });
      root.querySelectorAll('[data-info-updated]').forEach(function (date) { date.textContent = formatUpdatedDate(date.dataset.infoUpdated); });
    });
  });

  window.ImpactaInfoModule = {
    render: function () {
      void loadManagedPages();
      return '<div class="modal-overlay impacta-info-overlay" id="info-modal" aria-hidden="true"><section class="bottom-sheet impacta-info-sheet" role="dialog" aria-modal="true" aria-label="Informações e ajuda" tabindex="-1">' + renderCenter(false) + '</section></div>';
    },
    openSection: openSection,
    showHome: showHome,
    mountPublic: function () {
      const host = document.getElementById('impacta-info-public');
      if (!host) return;
      host.innerHTML = '<main class="impacta-info-public" id="impacta-info-public-main">' + renderCenter(true) + '</main>';
      window.addEventListener('load', syncPublicMetadata, { once: true });
      syncPublicMetadata();
      const requested = new URLSearchParams(window.location.search).get('section');
      if (requested) openSection(requested);
      void loadManagedPages().then(function () {
        if (requested && findRoot()?.dataset.activeSection === requested) openSection(requested);
      });
    }
  };
})();
