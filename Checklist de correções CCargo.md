# CCargo — Conferência de Cargas: checklist de correções para a IA desenvolvedora

> **Instrução para a IA que vai implementar:** leia este arquivo inteiro antes de alterar o código. Implemente os itens na ordem de prioridade (P0 → P1 → P2), sem reescrever o sistema do zero e sem quebrar os fluxos que já funcionam. Preserve a stack, o visual geral e os nomes de telas atuais, salvo quando um item pedir explicitamente o contrário. Para cada item concluído, marque o checkbox e, ao final, entregue um relatório com: (1) o que foi alterado, item a item; (2) migrações de banco necessárias e se são reversíveis; (3) testes executados e resultado; (4) qualquer decisão que você tomou por conta própria e qualquer pendência que dependa do dono do produto. Não apague dados existentes em produção sem uma forma segura e confirmável de fazê-lo; dados de teste para limpeza estão listados no final deste arquivo.

Sistema testado: https://ccargocargas.vercel.app — testes exploratórios realizados em 14/12/2026, logado e deslogado, em viewport de celular.

---

## 1. Contexto: a dor que o sistema resolve

A CCargo coleta mercadoria no cliente e transporta vários paletes no caminhão. Na chegada ao destino, durante a separação para as entregas, frequentemente se descobre que uma caixa não veio, veio a mais, veio a menos ou veio com o código errado. Hoje essa descoberta pode levar **3–4 dias**, quando o prazo para reclamar/regularizar já passou e ninguém sabe em que ponto a divergência nasceu.

**Objetivo do sistema:** apontar a divergência **imediatamente na descarga**, comparando o que foi bipado na coleta (origem) com o que foi bipado na chegada (destino), para agir dentro do prazo e saber onde o problema aconteceu.

**Princípio que deve guiar todas as correções:** o sistema não é só um contador de caixas; ele é **prova no ato, dentro do prazo**. Cada correção abaixo existe para fortalecer três coisas:

1. **Cadeia de conferência confiável** — papel/nota × origem × destino, sem atalhos que pulem etapas;
2. **Evidência auditável** — quem conferiu, quando, o que foi bipado, o que divergiu e o que foi alterado depois;
3. **Ação imediata** — divergência gera alerta e tratativa na hora, não fica esperando alguém abrir o dashboard dias depois.

## 2. O que já funciona e deve ser preservado

- Login e proteção de rotas: deslogado, `/dashboard` redireciona para `/login?redirectTo=%2Fdashboard`.
- Senha errada retorna a mesma mensagem genérica (“E-mail ou senha inválidos.”) para e-mail existente e inexistente — não vaza se a conta existe. Manter assim.
- Fluxo principal de ponta a ponta: nova coleta → bipagem na origem → liberação → conferência de descarga → conclusão, com totais atualizando no dashboard.
- Código de barras desconhecido exibe painel próprio (“Código não reconhecido no catálogo”).
- Busca dentro da carga e consulta de caixa solta (`/lookup`) funcionam.
- Duplo clique em “Iniciar Bipagem” não duplica a carga (botão desabilita com spinner). Manter esse padrão nos demais envios.
- Texto com `<script>` em justificativa não executa (escape correto). Manter.
- Cadastro barra envio vazio, e-mail malformado e senha com menos de 6 caracteres.

## 3. P0 — Confiança na cadeia de conferência (fazer primeiro)

### 3.1 Travar a máquina de estados das etapas, no servidor

**Problema observado:** numa carga com 0 caixas, ainda em “Bipando na Origem”, os botões “Conferir Chegada (Destino)”, “Concluir Descarga” e “Encerrar com Divergência” já estavam habilitados; registrar divergência moveu essa carga vazia para “Em Trânsito”. Depois de concluída, os botões da Etapa 1 (“Bateu com o Papel” / “Deu Diferença”) continuaram ativos. Foi possível bipar na origem depois da liberação, e o dashboard continuou mostrando “Saíram 0 cx” para essa carga — as contagens divergem entre telas.

- [ ] Definir estados explícitos da carga (ex.: `bipando_origem` → `aguardando_liberacao` → `em_transito` → `conferindo_destino` → `concluida` / `concluida_com_divergencia` / `cancelada`) e as transições permitidas entre eles.
- [ ] Validar **toda transição no servidor** (não só esconder botão na interface): destino só depois da liberação da origem; conclusão só depois da conferência de destino; carga concluída é somente leitura.
- [ ] Bloquear bipagem na origem após a liberação. Se for necessário corrigir, criar fluxo de **reabertura** restrito a perfil supervisor, com motivo obrigatório e registro em auditoria (ver 3.3).
- [ ] Impedir liberar/concluir carga com 0 caixas sem uma confirmação explícita e justificativa registrada (carga vazia pode ser legítima, mas nunca silenciosa).
- [ ] Fazer todas as contagens (dashboard, relatório, consulta) derivarem da **mesma fonte** (registros de bipagem), sem “snapshot” que fica desatualizado.

**Critério de aceite:** tentar, pela interface e por chamada direta à API, (a) concluir descarga de carga ainda na origem, (b) bipar na origem após liberação e (c) alterar carga concluída — as três tentativas devem ser recusadas com mensagem clara em português, e nenhuma contagem pode divergir entre dashboard e relatório.

### 3.2 Conferência em três vias: papel/nota × origem × destino

**Problema observado:** a quantidade do “papel” foi preenchida automaticamente igual à quantidade bipada na origem, sem digitação independente. Se o operador deixar de bipar uma caixa na origem, o destino bate com a origem e o sistema mostra “100% OK”, mesmo que o papel/nota do cliente dissesse outra quantidade. Isso mascara exatamente a divergência que o sistema existe para revelar.

- [ ] Permitir registrar a **quantidade esperada** (papel/nota/romaneio) por produto — e, se fizer sentido no modelo atual, por palete — de forma independente da bipagem. Começar com digitação manual; importação de arquivo fica para depois (ver P3).
- [ ] O relatório deve mostrar, por produto: **Esperado (papel) | Bipado na origem | Bipado no destino | Saldo**, destacando onde a diferença nasceu:
  - esperado ≠ origem → divergência na coleta/cliente;
  - origem ≠ destino → divergência no transporte/descarga;
  - código bipado que não consta no esperado → caixa errada/a mais.
- [ ] “Bateu com o Papel (Liberar)” só deve ser acionável após a quantidade esperada ter sido informada/conferida; se houver diferença, o caminho é registrar divergência com justificativa, não liberar como se tivesse batido.
- [ ] Não preencher a quantidade esperada automaticamente com a quantidade bipada. Se houver um atalho “usar quantidade bipada”, ele deve ser uma ação explícita do operador e ficar registrada na auditoria como tal.

**Critério de aceite:** criar carga com esperado 10, bipar 9 na origem e 9 no destino → o relatório acusa divergência de −1 na coleta (não “100% OK”). Criar carga com esperado 10, origem 10, destino 9 → divergência de −1 no transporte/descarga. Bipar no destino um código fora do esperado → item sinalizado como caixa a mais/errada.

### 3.3 Identidade do operador, logout e trilha de auditoria

**Problema observado:** não existe logout, perfil ou nome do operador em nenhuma tela; logado, abrir `/login` volta ao dashboard. Num aparelho compartilhado no galpão, não dá para trocar de operador nem afirmar quem conferiu. A justificativa de divergência e a observação da descarga, depois de salvas, não aparecem em nenhum lugar do relatório.

- [ ] Adicionar **logout** visível e o **nome do operador logado** no cabeçalho de todas as telas.
- [ ] Definir perfis mínimos (ex.: `operador` e `supervisor`) e aplicar as permissões dos itens deste checklist (reabertura, exclusão, aprovação de cadastro, cadastro de produto durante bipagem).
- [ ] Avaliar tempo de expiração de sessão adequado a aparelho compartilhado e, se houver expiração, avisar o operador sem perder bipagem em andamento.
- [ ] Criar **trilha de auditoria** por carga: cada evento relevante (criação, início/fim de bipagem, liberação, divergência, conclusão, reabertura, edição, cancelamento) registra quem fez, quando (fuso America/Sao_Paulo) e, quando aplicável, o motivo.
- [ ] Exibir no relatório a justificativa de divergência e a observação da descarga, com autor e data/hora. Nada que o operador digitar pode “sumir” da interface.

**Critério de aceite:** dois operadores diferentes usando o mesmo aparelho conseguem sair e entrar com suas contas; o relatório de uma carga mostra quem coletou, quem liberou, quem conferiu a descarga, quando, e o texto integral das justificativas/observações.

### 3.4 Cadastro de operador seguro e recuperação de senha

**Problema observado:** a tela de login expõe cadastro público (“Primeiro acesso no celular? Cadastrar operador”) só com nome, e-mail e senha, sem código de convite, aprovação ou restrição visível ao domínio da empresa — embora o texto diga “Acesse com seu e-mail corporativo”. Não foi possível confirmar se um e-mail externo qualquer consegue se cadastrar e acessar os dados operacionais (o e-mail fictício de teste em domínio reservado foi rejeitado pelo provedor). Ao tentar cadastrar um e-mail que já existe, o sistema mostrou “Conta criada com sucesso! Faça login abaixo para iniciar a operação.”, o que é enganoso: o operador tentará entrar com a senha que acabou de “criar” e não conseguirá. Também não há “esqueci minha senha” nem mostrar/ocultar senha, e a política visível é só o mínimo de 6 caracteres.

- [ ] Definir e implementar a política de cadastro. **Padrão sugerido se o dono do produto não decidir o contrário:** cadastro novo nasce **pendente de aprovação** por supervisor e, enquanto pendente, não enxerga nenhum dado operacional. Alternativas aceitáveis: somente convite ou somente domínio corporativo — mas alguma trava precisa existir e estar visível na tela.
- [ ] Corrigir a mensagem de e-mail já cadastrado para não afirmar que a conta foi criada. Sem vazar se a conta existe, algo como: “Se este e-mail ainda não tiver conta, o cadastro foi recebido. Se você já tem conta, faça login ou recupere a senha.”
- [ ] Implementar **“Esqueci minha senha”** completo (solicitar → e-mail → redefinir → entrar) e botão mostrar/ocultar senha nos campos de senha.
- [ ] Fortalecer a política de senha além do mínimo de 6 (ex.: mínimo de 8 com letras e números) e mostrar as regras na tela antes do envio, com mensagens em português.
- [ ] Traduzir/padronizar todas as mensagens de validação para português, incluindo as do provedor de autenticação (hoje aparecem mensagens como “Please fill out this field.” e “Email address … is invalid”).

**Critério de aceite:** cadastrar um e-mail externo novo não dá acesso aos dados operacionais antes da aprovação (ou é recusado, conforme a política escolhida); cadastrar e-mail existente não mostra mensagem de sucesso falsa; um operador que esqueceu a senha consegue recuperar o acesso sozinho.

### 3.5 Divergência gera ação imediata

**Problema observado:** a divergência vira apenas um status dentro do sistema. Se ninguém abrir o dashboard, ela espera — recriando, em formato digital, o atraso de 3–4 dias que o sistema deveria eliminar.

- [ ] Ao registrar divergência (na coleta ou na descarga), gerar **alerta visível** no dashboard (badge/fila de divergências) com carga, cliente, tipo de divergência, quantidade, quem registrou e há quanto tempo está aberta.
- [ ] Criar uma **fila de tratativa de divergências** com responsável e status (ex.: aberta → em tratativa → resolvida), para acompanhar o prazo de regularização.
- [ ] Permitir **compartilhar o relatório da carga** fora do sistema (link, PDF ou texto pronto para WhatsApp/e-mail — implementar pelo menos uma forma) para avisar supervisor/cliente no ato.
- [ ] Se houver infraestrutura de notificação disponível (e-mail/push), disparar aviso aos destinatários configurados no momento da divergência; se não houver, deixar o ponto de extensão pronto e documentado.

**Critério de aceite:** ao encerrar uma descarga com divergência, ela aparece imediatamente na fila de divergências do dashboard com idade contando, e é possível enviar o relatório da carga para fora do sistema em menos de 1 minuto a partir dessa tela.

### 3.6 Corrigir “Desfazer”, “Descartar” e o fluxo de código desconhecido

**Problema observado:** após bipar, clicar em “Desfazer” apenas fechou o painel e o total continuou o mesmo — não desfez. No painel de código não reconhecido, “Descartar (Lote/Validade)” não fechou o painel mesmo após vários cliques. O painel de código desconhecido aparece abaixo da dobra, sem rolar a tela nem dar aviso, então o feedback é fácil de perder. “OK Visual” no destino não produziu mudança visível.

- [ ] “Desfazer” deve realmente remover a última bipagem e atualizar os totais na hora, com confirmação visual do que foi desfeito.
- [ ] “Descartar” deve fechar o painel de código desconhecido sem somar nada.
- [ ] Todo resultado de bipagem (sucesso, código desconhecido, erro) deve aparecer **na área visível da tela** (toast/alerta + rolagem/foco para o painel), com som e/ou vibração no celular, para o operador não precisar olhar para a tela a cada caixa.
- [ ] Definir o que “OK Visual” faz: ou ele registra uma conferência visual auditável (quem, quando, em qual palete) com feedback visível, ou o botão sai da interface. Botão que não faz nada visível não pode existir em fluxo de galpão.
- [ ] “Cadastrar e Somar” um código desconhecido durante a bipagem pode mascarar justamente a caixa com código errado. Marcar produtos cadastrados assim como **pendentes de revisão** (ou exigir perfil supervisor) e sinalizar no relatório que aquele item entrou por cadastro durante a conferência.

**Critério de aceite:** bipar uma caixa, desfazer e ver o total voltar; bipar código desconhecido, descartar e ver o painel fechar sem somar; em nenhum caso o operador fica sem retorno visível do que aconteceu.

### 3.7 Validações e duplicidades

**Problema observado:** número de carga duplicado foi aceito duas vezes sem aviso; placa “123” foi aceita sem validação de formato; código “123” foi aceito como DUN-14 no catálogo; quantidade “-5” no lançamento de palete fechado virou silenciosamente 5.

- [ ] Número de carga: impedir duplicidade ou, no mínimo, avisar e pedir confirmação explícita mostrando a carga existente. **Padrão sugerido:** único por cliente entre cargas não canceladas; se o dono do produto confirmar que o número pode repetir, manter o aviso.
- [ ] Validar placa nos formatos brasileiro antigo e Mercosul quando o campo for preenchido, com mensagem de erro no próprio campo.
- [ ] Validar códigos de barras por tipo: DUN-14 com 14 dígitos, EAN com 13 dígitos, incluindo dígito verificador quando aplicável; código interno com regra própria documentada.
- [ ] Quantidade deve ser inteiro positivo; valor inválido (negativo, zero, texto) gera erro claro no campo — **nunca** converter silenciosamente (o caso “-5” → 5 não pode se repetir).
- [ ] Aplicar o mesmo padrão de erro em todos os formulários: mensagem em português, junto ao campo, dizendo o que corrigir. Enviar formulário vazio deve destacar o campo faltante, não só mostrar texto genérico.

**Critério de aceite:** repetir os quatro casos observados (carga duplicada, placa “123”, DUN-14 “123”, quantidade “-5”) e todos serem barrados ou avisados explicitamente, sem gravar dado errado.

### 3.8 Editar, cancelar e excluir com auditoria

**Problema observado:** não há editar, cancelar nem excluir carga, cliente ou produto na interface. Erro de digitação ou dado de teste fica para sempre, e a limpeza só é possível mexendo direto no banco.

- [ ] Permitir **editar** dados cadastrais da carga (cliente, origem, destino, placa, motorista) antes da liberação; depois da liberação, somente supervisor, com motivo e auditoria.
- [ ] Permitir **cancelar** carga com motivo obrigatório (cancelada sai das filas operacionais, mas continua consultável no histórico).
- [ ] Permitir **desativar** cliente/produto do catálogo (exclusão lógica), sem apagar o histórico das cargas que os usaram.
- [ ] Exclusão definitiva, se existir, somente para supervisor, com confirmação forte e registro em auditoria.

**Critério de aceite:** um erro de digitação no motorista é corrigível pela interface; uma carga criada por engano pode ser cancelada com motivo e some da operação sem sumir do histórico; nenhum dado some sem deixar rastro de quem removeu e por quê.


---

## 4. P1 — Operação no galpão (usabilidade que decide a adoção)

Se bipar no sistema for mais lento ou mais confuso que o papel, o operador volta para o papel — e a dor volta junto. Estes itens tratam disso.

### 4.1 Bipagem rápida e à prova de erro

- [ ] Testar e otimizar a bipagem por câmera no celular (velocidade de leitura, foco, lanterna se o aparelho suportar) e a leitura por coletor/teclado Bluetooth, se for o caso de uso.
- [ ] Evitar contagem dupla por leitura repetida acidental do mesmo código em sequência rápida (debounce configurável), sem impedir bipar caixas iguais legítimas em sequência normal.
- [ ] “Palete OK (1 clique)” no destino é fácil demais de apertar sem conferir: exigir uma confirmação que mostre o resumo do palete (produto e quantidade esperada) antes de confirmar, e registrar quem confirmou.
- [ ] Fluxo “Faltou/Avaria” deve permitir registrar tipo (falta, sobra, avaria, código errado), quantidade e foto opcional da caixa/palete.
- [ ] Avaliar registrar número de lacre do palete na origem e conferir na chegada, se a operação usar lacres.
- [ ] Permitir retomar uma bipagem interrompida (fechar o navegador no meio e voltar) sem perder o que já foi bipado.

### 4.2 Internet ruim no galpão

- [ ] A bipagem não pode travar por falta de sinal: enfileirar leituras localmente e sincronizar quando a conexão voltar, mostrando ao operador o que está pendente de sincronização.
- [ ] Se offline completo for inviável nesta etapa, no mínimo: mensagens claras de erro de conexão, nenhuma leitura perdida silenciosamente e botão de tentar novamente.

### 4.3 Feedback e consistência da interface

- [ ] Clicar em “Consultar” na consulta de caixa solta com campo vazio deve dar retorno (hoje não acontece nada visível); clicar no botão e apertar Enter devem se comportar igual (hoje o clique pareceu não funcionar até apertar Enter).
- [ ] Navegação principal hoje é só com ícones, sem rótulo: adicionar texto ou, no mínimo, nome acessível e dica visual do que cada ícone faz.
- [ ] Corrigir placeholders cortados no celular (ex.: “Bipe o código de barras ou…”, “Buscar SKU ou produto bipado n…”) encurtando o texto.
- [ ] A tabela de resumo do relatório espreme a coluna “Saldo” para fora da tela em retrato: transformar em cartões empilhados ou permitir rolagem horizontal evidente no celular.
- [ ] Padronizar terminologia: usar sempre “palete” (hoje mistura com “Pallet Concluído (Lacrar)”) e revisar textos como “Bateu com o Papel” para linguagem que o operador entenda de primeira.
- [ ] Página 404 em português, com botão “Voltar ao login” (hoje é a página genérica em inglês do framework).
- [ ] Modo de cadastro de operador deve sobreviver a recarregar a página e ser acessível por link direto (hoje recarregar volta para o login); clicar no logo não deve descartar o parâmetro de redirecionamento pós-login.
- [ ] Trocar o placeholder de nome do cadastro, que hoje parece nome de pessoa real (“Ex: Riebson Silva”), por um exemplo fictício genérico.
- [ ] Revisar contraste de textos claros (placeholder, link “Primeiro acesso…”) e deixar o foco de teclado visível em todos os controles.

### 4.4 Dashboard e busca para o dia a dia

- [ ] Filtros no dashboard por status, cliente e período, além da busca por número de carga já existente.
- [ ] Destacar cargas paradas há muito tempo em cada etapa (ex.: bipando na origem há horas, em trânsito há dias) para nada ficar esquecido.
- [ ] Se o volume de cargas crescer, paginar ou carregar sob demanda as listas, sem travar no celular.

---

## 5. P2 — Gestão e evolução (depois que P0 e P1 estiverem sólidos)

- [ ] **Indicadores de divergência:** taxa de divergência por cliente, produto, operador e rota/período, para atacar a causa raiz (ex.: um cliente que sempre manda caixa a menos, um produto cujo código sempre vem errado).
- [ ] **Catálogo De-Para com governança:** impedir SKU/código de barras duplicado para o mesmo cliente, permitir editar/desativar produto e revisar itens cadastrados durante bipagem (ver 3.6).
- [ ] **Exportação:** relatório de carga e lista de divergências em PDF/CSV para enviar ao cliente e arquivar.
- [ ] **Configuração de alertas:** destinatários e canais do alerta de divergência configuráveis por cliente/unidade.
- [ ] **Testes automatizados:** cobrir com testes as transições de estado (3.1), as validações (3.7) e os fluxos felizes e de divergência de ponta a ponta, para as correções não regredirem.
- [ ] **Permissões refinadas:** se surgirem papéis novos (ex.: cliente que só consulta suas cargas), desenhar a partir dos perfis de 3.3, sem expor dados de outros clientes.

## 6. Fora de escopo agora (não fazer nesta rodada)

- Transformar o sistema em ERP/TMS completo (financeiro, roteirização, emissão de documentos fiscais etc.). O valor está em resolver a conferência muito bem.
- Importação automática de nota/romaneio e integração com sistemas do cliente — desejável no futuro, mas só depois que a conferência em três vias manual estiver funcionando e sendo usada.
- Reescrever a stack ou o visual por preferência estética.

---

## 7. Roteiro de reteste (executar ao final e reportar o resultado)

1. **Fluxo feliz:** criar carga com quantidade esperada, bipar origem igual ao esperado, liberar, bipar destino igual, concluir → status “Concluída / 100% OK”, contagens iguais em dashboard, relatório e consulta.
2. **Falta na coleta:** esperado 10, origem 9 → divergência apontada já na liberação, com justificativa visível no relatório.
3. **Falta no transporte:** esperado 10, origem 10, destino 9 → divergência na descarga, alerta na fila de divergências, relatório compartilhável.
4. **Caixa a mais/errada:** bipar no destino código fora do esperado → item sinalizado, sem somar como se fosse esperado.
5. **Fora de ordem:** tentar concluir descarga antes da liberação, bipar na origem após liberar e editar carga concluída → tudo recusado com mensagem clara.
6. **Correção de bipagem:** bipar, desfazer (total volta), bipar código desconhecido, descartar (painel fecha, nada soma).
7. **Validações:** carga duplicada, placa “123”, DUN-14 “123”, quantidade “-5” → barrados/avisados, nada gravado errado.
8. **Acesso:** cadastro novo não acessa dados antes da aprovação; e-mail já cadastrado não mostra sucesso falso; esqueci-minha-senha funciona; logout troca de operador no mesmo aparelho; senha errada mantém a mensagem genérica.
9. **Auditoria:** relatório mostra quem fez cada etapa, quando, justificativas e observações na íntegra; cancelamento e reabertura aparecem com motivo.
10. **Galpão:** bipagem por câmera em sequência, retorno sonoro/visual a cada leitura, comportamento com conexão instável sem perda silenciosa de leituras.

## 8. Dados de teste criados durante os testes exploratórios (limpar com segurança)

Estes registros foram criados em 14/12/2026 para testar o sistema e continuavam lá porque a interface não oferece excluir. Remover pelo caminho seguro que for criado no item 3.8 (ou por script de limpeza revisado), sem tocar em nenhum outro dado:

- Carga `TESTE-MUSE-1412` concluída (5/5) — ID `28243cce-90d1-48fc-b18a-c6fe7d38766c`
- Carga `TESTE-MUSE-1412` duplicada, em trânsito, com divergência registrada — ID `2705a1e0-a320-483f-b339-aac62ddca5ca`
- Cliente `TESTE MUSE 14/12` (sigla `TM14`) no catálogo
- Produto SKU `TESTE-MUSE-1412` (“PRODUTO TESTE MUSE 14/12”) no catálogo

## 9. Decisões que o dono do produto pode confirmar (não bloquear a implementação)

Se não houver resposta, seguir os padrões sugeridos nos itens acima e registrar a escolha no relatório final:

1. Política de cadastro de operador: aprovação por supervisor (sugerido), convite ou domínio corporativo?
2. Número de carga pode se repetir para o mesmo cliente em dias diferentes?
3. Quem informa a quantidade esperada (papel/nota): operador da coleta, escritório antes da coleta, ou os dois?
4. Quem deve receber o alerta de divergência e por qual canal (dentro do sistema, e-mail, WhatsApp)?
5. A operação usa lacre numerado nos paletes? Foto de avaria é obrigatória ou opcional?
6. Qual o prazo típico para regularizar uma divergência com o cliente? (Define o alerta de idade na fila de tratativa.)

---

*Documento gerado a partir de testes exploratórios em 14/12/2026. Ao concluir as correções, o sistema será retestado com o roteiro da seção 7.*
