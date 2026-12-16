# CCargo — Conferência de Cargas: checklist v2 (pendências do reteste)

> **Instrução para a IA que vai implementar:** este arquivo substitui o checklist anterior como lista de trabalho. Ele contém **somente o que o reteste de 14–15/12/2026 comprovou que ainda não funciona**, com a evidência de cada falha. Na rodada anterior foram adicionadas funcionalidades (pré-cadastro de itens esperados, ocorrências com justificativa, seção de divergências no dashboard), mas as **regras** que sustentam a conferência não foram travadas — e é isso que esta rodada precisa corrigir. Não reescreva o sistema do zero, não quebre o que já funciona (seção 2) e não considere um item concluído só porque um botão sumiu ou foi desabilitado na interface: as regras de estado e de validação precisam valer também no servidor, inclusive acessando as telas por URL direta. Para cada item, marque o checkbox somente depois de executar o critério de aceite correspondente. Ao final, entregue o relatório no formato da seção 7, com evidência teste a teste. Se um item já tiver sido “implementado” na rodada anterior e mesmo assim falhou no reteste, encontre a causa raiz e adicione um teste automatizado que reproduza a falha antes de corrigir.

Sistema: https://ccargocargas.vercel.app — reteste logado em 14/12 23h54–15/12/2026 00h09 e reteste deslogado em 15/12/2026 00h09–00h10 (America/Sao_Paulo), em viewport de celular na parte logada.

**Placar do reteste:** dos 9 grupos P0 do checklist anterior, **nenhum foi totalmente corrigido** (6 parciais, 3 não corrigidos contando o grupo de acesso/cadastro). Dos 9 itens P1 avaliados, nenhum totalmente corrigido (1 parcial, 8 iguais).

---

## 1. Contexto: a dor que o sistema resolve

A CCargo coleta mercadoria no cliente e transporta vários paletes no caminhão. Na chegada ao destino, durante a separação para as entregas, frequentemente se descobre que uma caixa não veio, veio a mais, veio a menos ou veio com o código errado. Hoje essa descoberta pode levar **3–4 dias**, quando o prazo para reclamar/regularizar já passou e ninguém sabe em que ponto a divergência nasceu.

**Objetivo:** apontar a divergência **imediatamente na descarga**, comparando papel/nota × bipado na origem × bipado no destino, com evidência auditável (quem, quando, o quê) e ação imediata dentro do prazo.

**Princípio inegociável desta rodada:** o sistema nunca pode atestar que uma conferência “bateu” quando ela não bateu, nunca pode permitir alterar uma etapa já encerrada sem rastro, e nunca pode perder silenciosamente uma bipagem, uma justificativa ou uma observação. Falsa confiança é pior que ausência de sistema, porque o cliente passa a confiar num relatório errado.

## 2. O que melhorou e deve ser preservado

- Pré-cadastro de itens esperados (produto/palete/quantidade) — a funcionalidade existe; o que falta é ela deixar de ser opcional/escondida e a quantidade do papel nunca ser sobrescrita (item 3.1).
- Justificativas de divergência aparecem no relatório em “Ocorrências e Justificativas Registradas”, classificadas (“[ORIGEM × PAPEL]”, “[DESCARGA / DESTINO]”) — falta autor e data/hora por ocorrência (item 3.5).
- Dashboard tem seção “Cargas com Divergência Registrada” e o relatório tem “Parecer da Gestão / Resolução”, exigindo parecer para resolver — falta a divergência de coleta entrar na fila, idade/responsável/status e compartilhamento (item 3.5).
- SKU duplicado no catálogo é barrado com mensagem clara em português.
- “Descartar (Lote/Validade)” fecha o painel de código desconhecido na maioria dos casos — falta consistência (item 3.3).
- Feedback de bipagem aparece na área visível (“✓ Caixa registrada (+1)”).
- Nome do operador aparece no relatório — falta no cabeçalho, com logout (item 3.6).
- Consulta de caixa solta responde igual ao clique e ao Enter; código desconhecido retorna “Código não encontrado”.
- Proteção de rotas deslogado e mensagem genérica de senha errada (“E-mail ou senha inválidos.”, igual para e-mail existente e inexistente) continuam corretos. Manter.
- Dados de teste da primeira rodada foram limpos. Os dados do reteste estão listados na seção 6 para limpeza nesta rodada.

## 3. Bloqueadores — regras que precisam valer de verdade

### 3.1 A quantidade do papel nunca pode ser sobrescrita

**Evidência do reteste:** carga com quantidade esperada (papel) **10** e bipagem na origem **9**. Ao clicar em “Bateu com o Papel”, o sistema liberou a carga e a tabela consolidada mudou o Papel de **10 para 9**, exibindo **“100% igual”**. Somente depois, ao clicar em “Deu Diferença”, o papel voltou a 10 com diferença de −1. Além disso, o pré-cadastro de itens esperados é opcional, fica escondido numa área expansível e traz texto dizendo que não precisa digitar; numa outra carga, a coluna Papel do consolidado mostrou “—” antes da liberação.

- [ ] A quantidade esperada (papel/nota) é um dado **independente e imutável pela bipagem**: nenhum botão de liberação, conferência ou conclusão pode alterá-la. Correção da quantidade esperada, se permitida, é edição explícita com motivo e auditoria.
- [ ] Informar a quantidade esperada deixa de ser opcional para liberar a carga: sem esperado informado, não libera como “bateu” (no máximo, libera registrando divergência/pendência explícita, se o dono do produto quiser esse caminho).
- [ ] Se origem ≠ papel, o botão/ação “Bateu com o Papel” fica **bloqueado** (interface e servidor) e o único caminho é registrar divergência classificada como coleta/origem, com justificativa.
- [ ] O relatório mostra sempre, por produto: **Esperado (papel) | Origem | Destino | Saldo**, sem “—” quando o esperado foi informado, e classifica onde a diferença nasceu (coleta, transporte/descarga ou caixa a mais/errada).
- [ ] Remover ou reescrever o texto que incentiva não digitar o esperado; o pré-cadastro deve estar visível no fluxo de criação da carga, não escondido.

**Critério de aceite:** esperado 10, origem 9 → impossível liberar como “bateu” por qualquer caminho (botão, URL direta ou chamada à API); a tabela continua mostrando Papel 10, Origem 9, diferença −1 classificada como coleta. Esperado 10, origem 10, destino 9 → diferença −1 classificada como transporte/descarga. Em nenhum cenário o valor do papel muda sozinho.

### 3.2 Travar a máquina de estados, inclusive após liberação e conclusão

**Evidência do reteste:** carga com **0 caixas** ainda na origem permitia “Conferir Chegada”, “Concluir Descarga” e “Deu Diferença”, e foi concluída como **“Concluída / 100% OK”** sem confirmação nem justificativa (só o botão “Bateu com o Papel do Cliente” estava desabilitado). Botões da Etapa 1 continuaram ativos após a liberação e após a conclusão. Acessando diretamente a URL de bipagem da origem de uma carga **concluída**, uma bipagem foi aceita (0 → 1) e o dashboard continuou mostrando essa carga concluída com 0 caixas.

- [ ] Definir estados e transições permitidas e validar **toda transição no servidor**: destino só após liberação da origem; conclusão só após conferência de destino; carga concluída é somente leitura em qualquer tela e URL.
- [ ] Bipagem na origem após a liberação é recusada com mensagem clara de regra, inclusive por URL direta e por chamada à API.
- [ ] Liberar ou concluir carga com 0 caixas exige confirmação explícita **e** justificativa registrada — ou é bloqueado, conforme decisão do dono do produto registrada no relatório final. Nunca silencioso e nunca “100% OK” sem esse registro.
- [ ] Correção após liberação/conclusão só por fluxo de **reabertura** com perfil supervisor, motivo obrigatório e auditoria; reabrir volta a carga a um estado explícito, sem apagar o histórico anterior.
- [ ] Todas as contagens (dashboard, relatório, consulta, fila de divergências) derivam da mesma fonte; após qualquer ação, nenhuma tela pode mostrar total diferente de outra para a mesma carga.

**Critério de aceite:** repetir os três ataques do reteste — concluir descarga antes da liberação, bipar na origem após liberar/concluir (inclusive por URL direta) e concluir carga vazia — e todos serem recusados ou exigirem o fluxo formal de justificativa/reabertura, com mensagem em português explicando a regra. Dashboard e relatório sempre com os mesmos números.

### 3.3 Desfazer, OK Visual, Palete OK, vincular código e confiabilidade da bipagem

**Evidência do reteste:** “Desfazer” continuou sem desfazer (total 2/10 permaneceu 2/10 após clicar e recarregar). “OK Visual” e “Palete OK” não pediram confirmação, não mostraram resumo e não produziram efeito visível imediato (0/2 continuou 0/2; 7/10 continuou 7/10); depois, o dashboard mostrou 1/2 conferido sem ser possível atribuir a qual ação. “Vincular e Somar +1” de código desconhecido também não deu retorno visível, nem marcação de pendente de revisão, nem registro no relatório. “Descartar” funcionou na maioria das vezes, mas uma vez o painel permaneceu. Bipagens rápidas no destino foram perdidas enquanto o campo estava desabilitado e os totais atrasaram até recarregar.

- [ ] “Desfazer” remove de fato a última bipagem, atualiza os totais na hora e confirma visualmente o que foi desfeito; recarregar a página mantém o total desfeito.
- [ ] “Descartar” fecha o painel de código desconhecido **sempre**, sem somar nada.
- [ ] “OK Visual” e “Palete OK”: ou registram conferência auditável (quem, quando, qual palete, quantidade confirmada) com confirmação mostrando o resumo antes de aplicar e feedback imediato depois — ou saem da interface. Nenhuma ação pode ter efeito invisível, atrasado ou impossível de atribuir.
- [ ] “Vincular e Somar” código desconhecido: retorno imediato, registro no relatório e marcação de **pendente de revisão** (ou exigência de supervisor), porque vincular na hora pode mascarar a caixa com código errado.
- [ ] Bipagem em sequência rápida não perde leituras: enfileirar leituras enquanto uma está sendo processada, sem desabilitar o campo de um jeito que descarte códigos, e atualizar os totais sem precisar recarregar. Se uma leitura falhar, avisar na hora qual código falhou.

**Critério de aceite:** bipar 10 caixas em sequência rápida e o total ser 10 sem recarregar; desfazer uma e o total cair na hora e continuar caído após recarregar; descartar código desconhecido 5 vezes seguidas e o painel fechar nas 5; usar OK Visual/Palete OK/Vincular e ver imediatamente o efeito, com registro de quem fez.

### 3.4 Validações que continuam aceitando dado errado

**Evidência do reteste:** número de carga duplicado foi aceito novamente sem aviso; placa “123” foi aceita; código “123” foi aceito como DUN-14 no catálogo; quantidade “-5” no lançamento de palete fechado virou “05” e somou **+5** sem aviso; quantidade 0 não somou, mas também não mostrou mensagem.

- [ ] Número de carga duplicado: bloquear ou avisar com confirmação explícita mostrando a carga existente. Padrão sugerido: único por cliente entre cargas não canceladas.
- [ ] Placa validada nos formatos brasileiro antigo e Mercosul quando preenchida, com erro no próprio campo.
- [ ] Código de barras validado por tipo: DUN-14 com 14 dígitos, EAN com 13 dígitos, dígito verificador quando aplicável; regra do código interno documentada.
- [ ] Quantidade somente inteiro positivo; negativo, zero ou texto gera erro claro no campo e **nada é gravado**. Conversão silenciosa de “-5” para 5 é proibida em qualquer campo numérico do sistema — revisar todos, não só este.
- [ ] Todo erro de validação em português, junto ao campo, dizendo o que corrigir.

**Critério de aceite:** repetir os cinco casos (carga duplicada, placa “123”, DUN-14 “123”, quantidade “-5”, quantidade 0) e todos serem barrados/avisados explicitamente, sem gravar dado errado.

### 3.5 Divergência: fila completa, evidência e ação imediata

**Evidência do reteste:** a divergência de transporte apareceu na seção do dashboard e o “Resolver Ocorrência” exigiu parecer — bom começo. Mas a divergência de **coleta** não apareceu nessa seção (a carga constava só como “Aguardando Chegada”); a fila não mostra idade, responsável nem status de tratativa; não há alerta nem forma de compartilhar o relatório; as ocorrências não mostram autor nem data/hora; e a observação da descarga digitada no fluxo feliz não apareceu no relatório e sumiu após recarregar.

- [ ] **Toda** divergência entra na fila do dashboard, seja de coleta, transporte/descarga ou caixa a mais/errada, com carga, cliente, tipo, quantidade, quem registrou e há quanto tempo está aberta.
- [ ] Fila com responsável e status de tratativa (ex.: aberta → em tratativa → resolvida), para acompanhar o prazo de regularização com o cliente.
- [ ] Cada ocorrência e cada observação exibem autor e data/hora (fuso America/Sao_Paulo) no relatório. Observação da descarga é salva e exibida — nada que o operador digitar pode sumir.
- [ ] Compartilhar o relatório da carga para fora do sistema (link, PDF ou texto pronto para WhatsApp/e-mail — pelo menos uma forma), a partir da tela da divergência, em menos de 1 minuto.
- [ ] Se houver infraestrutura de notificação, disparar alerta aos destinatários configurados no momento da divergência; se não houver, deixar o ponto de extensão pronto e documentado no relatório final.

**Critério de aceite:** gerar divergência de coleta e de transporte e ambas aparecerem na fila com idade contando; abrir o relatório e ver autor, data/hora, justificativa e observação na íntegra; compartilhar o relatório para fora do sistema a partir da divergência.

### 3.6 Identidade, logout, perfis, editar/cancelar/excluir

**Evidência do reteste:** continua não havendo logout, perfil ou nome do operador no cabeçalho (só ícones sem rótulo e “Nova Coleta”); o nome aparece apenas no relatório, sem autor/data por etapa. Não há editar, cancelar, excluir ou desativar carga, cliente ou produto em nenhuma tela — por isso os dados do reteste ficaram presos no sistema (seção 6). Também não há fluxo de reabertura.

- [ ] Logout visível e nome do operador logado no cabeçalho de todas as telas; dois operadores conseguem trocar de conta no mesmo aparelho.
- [ ] Perfis mínimos (operador e supervisor) aplicados às ações sensíveis deste checklist: reabertura, cancelamento/exclusão, aprovação de cadastro, vincular código desconhecido.
- [ ] Trilha de auditoria por carga: criação, bipagens (início/fim por etapa), liberação, divergências, conclusão, reabertura, edição e cancelamento, cada um com quem e quando.
- [ ] Editar dados cadastrais da carga antes da liberação; depois, só supervisor com motivo e auditoria.
- [ ] Cancelar carga com motivo obrigatório: sai das filas operacionais, permanece no histórico.
- [ ] Desativar cliente/produto do catálogo (exclusão lógica), sem apagar o histórico das cargas que os usaram.
- [ ] Avaliar expiração de sessão para aparelho compartilhado sem perder bipagem em andamento, e registrar a decisão no relatório final.

**Critério de aceite:** trocar de operador no mesmo aparelho via logout/login; corrigir um erro de digitação pela interface; cancelar uma carga de teste com motivo e vê-la fora da operação mas dentro do histórico; desativar cliente/produto de teste; relatório mostrando quem fez cada etapa e quando.

### 3.7 Acesso e cadastro de operador (nada mudou no reteste deslogado)

**Evidência do reteste deslogado:** cadastro público continua só com nome/e-mail/senha, sem aviso de convite, aprovação ou restrição de domínio; cadastrar um e-mail já existente voltou a mostrar **“Conta criada com sucesso! Faça login abaixo para iniciar a operação.”**, e a senha inventada no cadastro ficou preenchida no campo de senha do login; continua sem “esqueci minha senha” e sem mostrar/ocultar senha; a política visível continua sendo só o mínimo de 6 caracteres, e uma senha fraca de 6 números passou pela tela e foi enviada ao provedor, que respondeu com o erro cru em inglês “email rate limit exceeded”; mensagens de validação continuam em inglês; 404 continua genérico em inglês sem botão de voltar; recarregar durante o cadastro volta ao login; o placeholder continua “Ex: Riebson Silva”; clicar no logo continua descartando o redirecionamento pós-login. Segue **não provado** se um e-mail externo real consegue se cadastrar e acessar os dados operacionais antes de qualquer aprovação — a tentativa com e-mail fictício chegou ao provedor e só parou no limite de envio, sem nenhuma trava aparecer no caminho.

- [ ] Implementar a política de cadastro e deixá-la inequívoca na tela antes do envio. Padrão sugerido: cadastro novo nasce **pendente de aprovação** por supervisor e, enquanto pendente, não enxerga nenhum dado operacional. Convite ou domínio corporativo também servem — alguma trava precisa existir e ser demonstrável em teste.
- [ ] Corrigir a mensagem de e-mail já cadastrado para não afirmar que a conta foi criada (sem vazar se a conta existe) e **limpar o campo de senha** ao voltar para o login — senha digitada no cadastro nunca pode ficar preenchida na tela de login.
- [ ] “Esqueci minha senha” completo: solicitar → e-mail → redefinir → entrar. E botão mostrar/ocultar senha nos campos de senha.
- [ ] Política de senha mais forte que o mínimo de 6 (ex.: mínimo de 8 com letras e números), com as regras visíveis na tela antes do envio.
- [ ] Todas as mensagens para o usuário em português, incluindo erros do provedor de autenticação (limite de envio, e-mail inválido etc.) traduzidos para mensagens claras — nenhum erro cru em inglês pode chegar ao operador.
- [ ] 404 em português com botão “Voltar ao login”; modo cadastro sobrevive a recarregar e é acessível por link direto; placeholder de nome fictício genérico; logo preserva o redirecionamento pós-login.

**Critério de aceite:** cadastrar um e-mail externo de teste controlado e demonstrar que ele **não** acessa dados operacionais antes da aprovação (ou é recusado pela política escolhida); cadastrar e-mail existente sem mensagem falsa de sucesso e sem senha preenchida no login; recuperar a senha de uma conta de teste de ponta a ponta; nenhum erro em inglês em nenhum fluxo de acesso.


---

## 4. Operação no galpão e UX que continuam pendentes

Estes itens não mudaram no reteste. São menos críticos que a seção 3, mas decidem se o operador usa o sistema ou volta para o papel.

- [ ] Navegação principal com rótulo em texto (hoje só ícones sem nome).
- [ ] Placeholders que cabem na tela do celular, sem corte (ex.: “Bipe o código de barras da…”, consulta de caixa solta).
- [ ] Tabela de resumo do relatório legível em retrato, sem a coluna “Saldo” espremida para fora da tela (cartões empilhados ou rolagem horizontal evidente).
- [ ] Terminologia consistente: sempre “palete” (hoje mistura com “Pallet List (Pré-cadastro)”) e textos que o operador entenda de primeira.
- [ ] “Consultar” vazio na consulta de caixa solta dá retorno visível pedindo o código.
- [ ] Formulário de nova coleta não perde tudo ao recarregar a página (rascunho salvo localmente ou aviso antes de sair).
- [ ] Filtros no dashboard por status, cliente e período, além da busca por número de carga; destaque para cargas paradas há muito tempo em cada etapa.
- [ ] Contraste adequado dos textos claros e foco de teclado visível em todos os controles.
- [ ] Bipagem por câmera rápida no celular e comportamento com internet ruim: leituras enfileiradas e sincronizadas depois, sem perda silenciosa; se offline completo for inviável agora, erro de conexão claro com tentativa de reenvio e nenhuma leitura descartada sem aviso. (Câmera e offline não puderam ser testados no reteste — demonstrar em aparelho real e relatar.)

## 5. Fora de escopo agora

- Transformar o sistema em ERP/TMS completo (financeiro, roteirização, documentos fiscais).
- Importação automática de nota/romaneio e integração com sistemas do cliente — só depois que a conferência em três vias manual estiver travada e em uso.
- Indicadores gerenciais avançados e exportações além do compartilhamento do relatório da carga (item 3.5) — desejáveis, mas não antes dos bloqueadores.
- Reescrever stack ou visual por preferência estética.

## 6. Dados de teste do reteste para limpar com segurança

Criados em 14–15/12/2026 e presos no sistema por não haver função de cancelar/excluir. Remover pelo caminho seguro criado no item 3.6 (ou script de limpeza revisado), sem tocar em nenhum outro dado, e confirmar a limpeza no relatório final:

- Carga `RETESTE-MUSE-1412-FELIZ` concluída 10/10/10 — ID `1c481a05-c0d2-4652-a03f-b71ea32df509`
- Carga `RETESTE-MUSE-1412-FALTA-COLETA` (papel 10, origem 9, divergência registrada) — ID `a9c241f1-ff45-45bf-9981-6ea1a823c49d`
- Carga `RETESTE-MUSE-1412-FALTA-TRANSPORTE` (10/10/9, divergência registrada) — ID `0ce6ef6d-bc27-426a-bc42-df9b30531216`
- Carga duplicada `RETESTE-MUSE-1412-FELIZ`, placa 123, concluída vazia e depois bipada — ID `34717949-e038-4248-add9-26c31e9c3f25`
- Carga `RETESTE-MUSE-1412-EXTRA-OK` (esperado/origem 2, destino ambíguo 1/2) — ID `92f442ea-56d6-4a3b-9842-e607a6745051`
- Cliente `RETESTE MUSE 14/12 DESCARTAVEL` (sigla `RT1412`) e produto SKU `RETESTE-MUSE-1412-DESC` no catálogo

## 7. Como entregar: roteiro de reteste e formato do relatório

Execute este roteiro ao final, na ordem, e reporte o resultado de cada cenário com evidência (tela, mensagem exata, números antes/depois). Cenário que não puder ser executado deve ser declarado como não testado, com o motivo — nunca presumido como funcionando.

1. **Papel imutável:** esperado 10, origem 9 → “Bateu” bloqueado em qualquer caminho; tabela mantém Papel 10 × Origem 9, divergência de coleta registrada com justificativa, autor e data/hora, e presente na fila do dashboard.
2. **Fluxo feliz três vias:** esperado 10, origem 10, destino 10 → concluída 100% OK, contagens iguais em dashboard, relatório e consulta, observação da descarga visível no relatório após recarregar.
3. **Falta no transporte:** esperado 10, origem 10, destino 9 → divergência classificada como transporte/descarga, na fila com idade/responsável/status, relatório compartilhável para fora do sistema.
4. **Caixa errada:** bipar no destino código fora do esperado → sinalizado como a mais/errada, sem somar como esperado; vincular exige revisão/supervisor e fica registrado.
5. **Fora de ordem:** concluir antes de liberar, bipar na origem após liberar e após concluir (inclusive por URL direta) e concluir carga vazia → recusados ou pelo fluxo formal de justificativa/reabertura, com mensagem clara.
6. **Correção e velocidade:** 10 bipagens rápidas sem perda e sem recarregar; desfazer uma e o total cair e permanecer após recarregar; descartar código desconhecido 5 vezes com o painel fechando nas 5; OK Visual/Palete OK com confirmação, efeito imediato e registro de quem fez.
7. **Validações:** carga duplicada, placa “123”, DUN-14 “123”, quantidade “-5” e 0 → barrados/avisados, nada gravado errado.
8. **Identidade e gestão:** logout e troca de operador no mesmo aparelho; editar antes da liberação; cancelar carga de teste com motivo (fora da operação, dentro do histórico); desativar cliente/produto de teste; auditoria mostrando quem fez cada etapa e quando.
9. **Acesso:** cadastro externo de teste sem acesso a dados antes da aprovação; e-mail existente sem sucesso falso e sem senha preenchida no login; esqueci-minha-senha de ponta a ponta numa conta de teste; senha errada mantendo a mensagem genérica; nenhum erro em inglês; 404 em português com botão de voltar.
10. **Galpão:** bipagem por câmera em aparelho real e comportamento com conexão instável, relatados com o que foi efetivamente observado.

**Formato do relatório final da implementação:**

| Item | Status (feito/parcial/não feito) | Evidência (cenário do roteiro + resultado observado) |
|---|---|---|
| 3.1 Papel imutável | | |
| 3.2 Máquina de estados | | |
| 3.3 Desfazer/OK/Vincular/velocidade | | |
| 3.4 Validações | | |
| 3.5 Fila de divergências e evidência | | |
| 3.6 Identidade/gestão/auditoria | | |
| 3.7 Acesso e cadastro | | |
| 4. Galpão e UX | | |
| 6. Limpeza dos dados de teste | | |

Incluir ainda: migrações de banco necessárias e se são reversíveis; testes automatizados criados (especialmente os que reproduzem as falhas do reteste); decisões tomadas por conta própria; e pendências que dependem do dono do produto (política de cadastro, quem informa a quantidade esperada, destinatários/canal do alerta de divergência, uso de lacre numerado, prazo típico de regularização com o cliente).

---

*Documento gerado a partir do reteste de 14–15/12/2026. Ao concluir esta rodada, o sistema será retestado com o roteiro da seção 7, cenário por cenário.*

---

## 8. Simplificação para o operador leigo (incluir nesta rodada)

**Contexto de uso informado pelo dono do produto:** quem opera o sistema é uma pessoa leiga, com o celular numa mão e o leitor de código de barras na outra. Há um profissional responsável por cliente acompanhando a montagem da carga na origem, e outras pessoas conferindo no destino/centro de distribuição. As telas atuais foram avaliadas como poluídas, com informação demais para esse público — o que aumenta erro, tempo de treinamento e risco de o operador abandonar o sistema ou confirmar sem conferir.

**Princípio:** não remover informação do sistema; **separar por papel**. O operador vê somente a tarefa dele, uma decisão por tela. Dashboard completo, catálogo, relatórios, divergências de todos os clientes e parecer de gestão são telas de supervisor/gestão, não do operador de galpão.

### 8.1 Telas por papel

- [ ] **Operador da origem** (vinculado a um cliente): ao entrar, vê apenas o nome dele, o cliente dele, um botão grande “Iniciar coleta” e as coletas dele em andamento. Não vê cargas de outros clientes, catálogo, dashboard geral nem fila de divergências.
- [ ] **Operador do destino/CD:** ao entrar, vê apenas as cargas aguardando chegada/conferência e um botão grande “Conferir chegada”. Não vê criação de coleta nem catálogo.
- [ ] **Supervisor/gestão:** dashboard completo, divergências, relatórios, catálogo, aprovações e configurações.
- [ ] Formulário de nova coleta pré-preenchido com cliente e origem do operador logado; ele informa só o essencial (número da carga e quantidade esperada do papel). Placa/motorista, se necessários, ficam opcionais ou para depois, sem travar o início da bipagem.

### 8.2 Tela de bipagem enxuta

- [ ] A tela de bipagem mostra, em destaque e com fonte grande: palete atual, **quantas caixas já bipou e quantas faltam** (ex.: “Palete 2 — 37 de 40 caixas, faltam 3”), último item bipado e somente duas ações principais: “Desfazer última” e “Finalizar palete/carga”. Todo o resto sai da tela ou vai para uma área secundária (“mais opções”).
- [ ] O foco volta automaticamente para o campo de leitura após cada bipagem, para o leitor de código de barras funcionar sem o operador tocar na tela entre uma caixa e outra.
- [ ] Som e/ou vibração diferentes para leitura aceita, código desconhecido e erro — o operador não pode precisar olhar para a tela a cada caixa.
- [ ] Botões grandes, usáveis com uma mão e com luva, texto legível sob luz forte de galpão.
- [ ] Código desconhecido vira uma decisão simples em linguagem de operação, por exemplo: “Esta caixa não está na lista desta carga.” com opções “Separar a caixa” e “Chamar o supervisor”. Cadastrar produto/vincular código não é tarefa do operador leigo (ver item 3.3).
- [ ] “Faltou/Avaria” com opções simples e visuais (faltou, sobrou, caixa danificada, código errado), sem exigir texto livre para concluir; foto opcional quando fizer sentido.

### 8.3 Linguagem de operação, não de sistema

- [ ] Trocar jargões nas telas do operador por frases da tarefa: “Quantas caixas o papel diz?” em vez de itens esperados/pré-cadastro; “Bipe as caixas deste palete”; “Faltam 3 caixas”; “Terminamos este palete?”; “A carga chegou diferente do papel” em vez de ocorrência/divergência/parecer. Termos como SKU, DUN-14, De-Para, consolidado e etapa ficam restritos a supervisor/catálogo/relatório.
- [ ] Uma decisão por tela, em formato de passo a passo: o sistema sempre mostra qual é o próximo passo e um único botão principal para avançar. Ações destrutivas ou de exceção ficam visualmente separadas e pedem confirmação em linguagem simples.

**Critério de aceite (teste com usuário leigo):** entregar o celular logado como operador da origem a uma pessoa que nunca viu o sistema, sem treinamento prévio além de “registre esta coleta”, e ela conseguir iniciar a coleta, bipar um palete, corrigir uma bipagem errada e finalizar — sem precisar perguntar onde clica e sem enxergar telas de outros clientes ou de gestão. Repetir no destino com “confira a chegada desta carga”, incluindo uma caixa faltando e uma com código desconhecido. Registrar tempo, erros e dúvidas observados no relatório final da implementação.
