# CCargo — Conferência de Cargas: checklist v4 (pendências do reteste de 17/12/2026)

> **Instrução para a IA que vai implementar:** este arquivo substitui o checklist v3 como lista de trabalho. Ele contém somente o que o reteste de 17/12/2026 comprovou que ainda não funciona, mais uma seção separada do que continua **não provado**. Não reescreva o sistema do zero e não quebre o que já funciona (seção 2). Regra de status e validação precisa valer no servidor, não só escondendo botão. Marque cada checkbox somente depois de executar o critério de aceite e entregue o relatório no formato da seção 7. Se um item já tiver sido “implementado” e mesmo assim falhou no reteste, encontre a causa raiz e adicione teste automatizado que reproduza a falha antes de corrigir.

Sistema: https://ccargocargas.vercel.app — reteste logado como admin em 17/12/2026, 22h59–23h17 (America/Sao_Paulo). O perfil de operador de coleta (e-mail yahoo.com.br) **não foi testado** porque o e-mail completo ainda não foi informado; nenhuma conclusão deste arquivo vale para a tela nem para as permissões desse operador.

**Placar resumido:** divergência aberta agora é honesta (“Com Divergência”, nunca “100% OK”), bipagem rápida e sincronização funcionam sem recarregar, validações de quantidade foram corrigidas e auditoria de edição ficou completa. Quase todos os blocos ficaram parciais. O sistema ainda pode atestar “100% OK” onde papel × origem × destino diferem: após resolver a divergência e no atalho “sem papel”.

---

## 1. Princípio desta rodada

O sistema nunca pode atestar que uma conferência bateu quando ela não bateu — nem com divergência aberta, nem depois de resolvida, nem quando não havia papel. “Resolvida com parecer” e “sem papel” são estados legítimos, mas não são “100% OK”. Status exibido, selo do dashboard, fila, listas e relatório precisam contar a mesma história, derivada dos mesmos dados.

## 2. O que melhorou e deve ser preservado

- **Divergência aberta honesta:** falta na coleta (10/9/9), falta no transporte (10/10/9) e sobra (10/11/11) concluídas exibindo “Com Divergência” em detalhe, relatório e fila, nunca “100% OK/OK ✓”, com tipo, idade, autor, status e compartilhar WhatsApp/copiar/PDF.
- **Bipagem rápida funciona:** 10 leituras individuais em sequência com total ao vivo sem recarregar; fila de sincronização visível e drenando, sem aviso preso. O botão escuro “Desfazer última” desfaz de verdade (10→9, persiste após recarregar, foco volta ao campo).
- **Papel obrigatório na criação:** “Esperado no Papel (obrigatório)”; iniciar sem esperado é recusado com mensagem em português; exceção “sem papel” exige justificativa.
- **Validações corrigidas:** quantidade -5, 0, 1,5 e “abc” barrados em esperados e palete fechado, sem gravar nada; placa “123” e DUN-14 “123” barrados; carga duplicada exige “Motivo da exceção (obrigatório)”.
- **Caixa errada:** código desconhecido sinalizado sem somar, com Separar/Chamar supervisor/Vincular/Descartar; “Separar” registra autor/data e não soma. Palete OK e OK Visual agora têm modal de confirmação com resumo.
- **Auditoria e gestão completas nos caminhos testados:** edição antes e depois da liberação gera registro com campo, valor anterior/novo, motivo, autor e data; rascunho limpo após criar e recuperado identificado com “Limpar rascunho”; cancelar exige motivo e registra.
- **Acesso:** logout cai no login na hora, sem dados visíveis; mensagens específicas de campo em português no login/cadastro; senha errada genérica; e-mail existente sem falso sucesso; 404 em português.
- **Regressão:** fluxo feliz 10/10/10 conclui “100% OK” legítimo; papel 10×9 não libera como “bateu”; URL direta de bipagem na origem após conclusão recusada; script em justificativa não executa; nenhuma tela branca.

## 3. Bloqueadores

### 3.1 “100% OK” ainda aparece onde as quantidades diferem

**Evidência:** (a) a carga `RETESTE3-MUSE-1712-SOBRA` (papel 10, origem 11, destino 11), após resolver a divergência com parecer, saiu da fila corretamente, mas o detalhe virou verde **“Concluída (100% OK)”** e o dashboard mostra **“OK ✓”** — apesar de papel × origem × destino diferirem. (b) a carga `RETESTE3-MUSE-1712-SEM-PAPEL`, criada pela exceção “sem papel” com justificativa, na liberação ofereceu **“Usar quantidades bipadas (atalho auditado)”**; usando o atalho, o papel virou igual ao bipado (2), a observação registrou “Conferência com o papel: bateu 100% com o papel” — falso, não havia papel — e a carga concluiu verde **“Concluída (100% OK)”**. (c) os filtros “Concluídas/Com Divergência/Canceladas” do dashboard não renderizam lista alguma; as cargas `RETESTE2-MUSE-1612-*` do reteste anterior não foram localizadas (removidas, resolvidas ou inalcançáveis — não é prova de correção). Carga concluída só é alcançável pela fila, “Últimas Concluídas” ou link direto.

- [ ] Nenhum caminho exibe “100% OK” nem “OK ✓” se papel, origem e destino diferirem em qualquer item — inclusive após resolver a divergência com parecer. Rótulo correto: “Concluída com divergência resolvida”, com cor própria, em dashboard, lista, relatório e consulta.
- [ ] Carga “sem papel” nunca exibe “100% OK” nem afirma conferência com o papel. Rótulo correto: “Concluída sem papel (exceção)”. O atalho “usar quantidades bipadas” ou sai, ou é renomeado e registrado como ausência de papel, sem fabricar quantidade do papel igual ao bipado.
- [ ] Exceção “sem papel” registra também **quem autorizou**, além da justificativa e de quem registrou.
- [ ] Filtros/listas de concluídas, com divergência e canceladas exibem as cargas; toda carga concluída é alcançável pelo dashboard sem link direto. Explicar o destino das cargas `RETESTE2-MUSE-1612-*`.
- [ ] Teste automatizado: falta na coleta, falta no transporte, sobra e sem-papel, concluídos e com divergência resolvida, nenhum exibindo “100% OK”.

**Critério de aceite:** repetir os quatro casos e resolver as divergências; nenhum exibir “100% OK/OK ✓” em nenhuma tela; listas do dashboard mostrando as cargas concluídas/divergentes/canceladas.

### 3.2 Vincular código soma e vira definitivo antes da revisão

**Evidência:** código desconhecido `888888` no destino ofereceu botão literal **“Vincular e Somar +1”**; vincular à Paçoquinha somou imediatamente 0→1, sem etapa pendente/supervisor. A auditoria registrou “marcado para revisão”, mas a consulta do código `888888` já retorna Paçoquinha definitivamente. Desfazer removeu a contagem, mas não o vínculo. Além disso, “Chamar supervisor” foi clicado sem confirmação visível e **sem registro de auditoria** na carga. Caixa conhecida de produto fora da carga primeiro somou +1 como sobra e só saiu ao separar.

- [ ] Vincular código fica pendente **sem somar** e sem efeito na consulta/catálogo até aprovação de supervisor; só após aprovar o vínculo vale e a caixa conta. Operador comum não vincula.
- [ ] Desfazer/rejeitar a revisão desfaz também o vínculo pendente, sem resíduo no catálogo.
- [ ] “Chamar supervisor” confirma na tela (“Supervisor chamado às HH:MM”) e registra na auditoria com autor e data/hora; supervisor enxerga o chamado na fila.
- [ ] Caixa conhecida fora da carga não soma antes da decisão do operador: sinalizar e aguardar Separar/Chamar supervisor, como já acontece com código desconhecido.
- [ ] Modal de OK Visual em carga com divergência menciona a divergência existente antes de confirmar; título não pode ser “Tudo Certo” havendo diferença registrada.

**Critério de aceite:** bipar código desconhecido, vincular e ver total inalterado e consulta sem vínculo até aprovar; chamar supervisor e ver confirmação + auditoria + item na fila; caixa fora da carga sem somar antes da decisão.

### 3.3 Desfazer do banner e contadores por item

**Evidência:** o botão escuro “Desfazer última” funciona, mas o botão **“Desfazer” do banner verde não faz nada**: teste limpo em 1/10, um clique e 30s de espera, total permaneceu 1/10; o botão escuro então baixou para 0/10. Mesmo padrão no destino. Contadores por item ficam defasados em relação ao total do cabeçalho: linha do item em 1/10 após 10 bipagens, 0/10 após palete fechado de 10, 10/10 após desfazer para 9, “OK Visual (9 restantes)” com total 0.

- [ ] Todo botão “Desfazer” visível funciona igual, ou só existe um. Nenhum botão silencioso.
- [ ] Contador por item, total do cabeçalho, “restantes” e relatório derivam da mesma fonte e atualizam juntos a cada leitura, desfazer e lançamento de palete fechado, sem recarregar.

**Critério de aceite:** bipar 10, desfazer pelo banner e pelo botão escuro, conferir total e linha do item iguais antes e após recarregar.

## 4. Acesso, textos e UX restantes

**Evidência:** logo continua descartando o `redirectTo`. Restam rótulos em inglês/código: “conferente_origem”, “admin”, “unit_measure”, “dun14/internal/other” no catálogo e “etapa origin/destination” na auditoria. Textos truncados: nome do usuário no cabeçalho, placeholder da justificativa “sem papel” e textos da fila. Mensagens genéricas sem dizer o que corrigir: justificativa “sem papel” vazia e edição pós-liberação sem motivo (salvar não fez nada, sem mensagem específica).

- [ ] Logo preserva o redirecionamento pós-login (`redirectTo`).
- [ ] Nenhum rótulo em inglês/código para o usuário, incluindo catálogo, equipe e auditoria.
- [ ] Textos legíveis sem truncamento no celular; quando truncar for inevitável, texto completo ao tocar.
- [ ] Toda recusa diz o que corrigir, junto ao campo: justificativa vazia, motivo de edição vazio e equivalentes.

**Critério de aceite:** logo a partir de `/login?redirectTo=%2Fdashboard` preserva o destino; varredura das telas principais sem inglês/código nem truncamento; recusas com mensagem específica.

## 5. Operador de coleta: não testado nesta rodada

A tela do operador de coleta **não foi avaliada** porque o perfil yahoo.com.br não pôde ser acessado sem o e-mail completo. Continuam valendo, até prova em contrário nesse perfil, os critérios da seção 8 do checklist v2 e da seção 5 do v3: operador da origem só com nome, cliente dele, botão grande “Iniciar coleta” e coletas dele; destino só com cargas aguardando chegada e “Conferir chegada”; bipagem enxuta com “37 de 40, faltam 3” em fonte grande; som/vibração por resultado; linguagem de operação sem jargão; pessoa que nunca viu o sistema conclui coleta e chegada sem perguntar onde clica, incluindo caixa faltando e código desconhecido. Permissões de não-admin (reabrir, cancelar, editar pós-liberação, vincular, resolver divergência) devem ser recusadas para operador comum e isso precisa ser demonstrado nesse perfil.

## 6. Não provado — demonstrar, não presumir

- [ ] Conta externa real fica de fato sem acesso a dados antes da aprovação do supervisor.
- [ ] “Esqueci minha senha” de ponta a ponta numa conta de teste.
- [ ] Erro de limite de envio do provedor traduzido, sem erro cru.
- [ ] Celular real: layout, som/vibração, câmera, leitor de código de barras e internet ruim/offline com fila de sincronização.
- [ ] Exceção de carga duplicada criada de fato: marcação no histórico e regra de perfil supervisor (nesta rodada só foi provado que o motivo é obrigatório; nenhuma duplicada foi criada).

## 7. Dados deste reteste e roteiro de entrega

Dados criados em 17/12/2026, para limpar ou manter identificados como teste, sem tocar em nenhum outro dado:

- `RETESTE3-MUSE-1712-VELOCIDADE` (10/9/9, divergência de coleta aberta), `-FALTA-TRANSPORTE` (10/10/9, aberta), `-SOBRA` (10/11/11, resolvida e exibindo “100% OK”), `-FELIZ` (10/10/10, OK legítimo), `-SEM-PAPEL` (exceção, concluída “100% OK” pelo atalho), `-CANCELAR` (cancelada com motivo).
- Produto descartável `171299` (`RETESTE3-MUSE-1712-PRODUTO-ERRADO`) e código `888888` vinculado à Paçoquinha durante o teste de Vincular — vínculo efetivo na consulta, pendente de revisão na auditoria.

Roteiro de entrega, com evidência cenário a cenário; não executado é declarado não testado:

1. **Status honesto:** falta coleta, falta transporte, sobra e sem-papel concluídos e resolvidos → nenhum “100% OK” em nenhuma tela; listas do dashboard alcançando as cargas.
2. **Vincular/chamar supervisor:** pendente sem somar até aprovar; chamado com confirmação, auditoria e fila; caixa fora da carga sem somar antes da decisão.
3. **Desfazer/contadores:** banner e botão escuro desfazendo; item e total sempre iguais sem recarregar.
4. **Acesso/textos:** logo preservando `redirectTo`; sem inglês/código; recusas específicas.
5. **Operador leigo:** perfis de origem e destino com pessoa que nunca viu o sistema, tempo/erros/dúvidas registrados; permissões de não-admin recusadas.
6. **Não provados da seção 6:** demonstrar cada um ou declarar não testado.
7. **Regressão:** divergência aberta honesta, bipagem rápida, papel obrigatório, validações de quantidade, separar caixa, auditoria de edição, logout imediato e fluxo feliz continuam como na seção 2.

**Formato do relatório final da implementação:**

| Item | Status (feito/parcial/não feito/não testado) | Evidência (cenário + resultado observado) |
|---|---|---|
| 3.1 Nunca “100% OK” com diferença/sem papel | | |
| 3.2 Vincular pendente e chamar supervisor auditado | | |
| 3.3 Desfazer do banner e contadores | | |
| 4. Acesso, textos e UX | | |
| 5. Operador de coleta | | |
| 6. Não provados demonstrados | | |
| 7. Limpeza dos dados de teste | | |

Incluir ainda: migrações e reversibilidade; testes automatizados que reproduzem “100% OK” após resolução e no sem-papel, vínculo antes da revisão e desfazer do banner; decisões tomadas por conta própria; pendências do dono do produto (quem informa a quantidade esperada, quem recebe alerta de divergência e por qual canal, lacre numerado, foto de avaria, prazo de regularização).

---

*Documento gerado a partir do reteste de 17/12/2026 (admin logado + acesso deslogado ao final). A visão do operador de coleta será acrescentada quando esse perfil for testado. Ao concluir esta rodada, o sistema será retestado com o roteiro da seção 7, cenário por cenário.*
