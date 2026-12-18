# CCargo — Conferência de Cargas: checklist v3 (pendências do reteste de 16/12/2026)

> **Instrução para a IA que vai implementar:** este arquivo substitui o checklist v2 como lista de trabalho. Ele contém somente o que o reteste de 16/12/2026 comprovou que ainda não funciona, mais uma seção separada do que continua **não provado**. Não reescreva o sistema do zero e não quebre o que já funciona (seção 2). Regra de estado, status e validação precisa valer no servidor, não só escondendo botão na interface. Marque cada checkbox somente depois de executar o critério de aceite correspondente e entregue o relatório no formato da seção 7, com evidência cenário a cenário. Se um item já tiver sido “implementado” e mesmo assim falhou no reteste, encontre a causa raiz e adicione teste automatizado que reproduza a falha antes de corrigir.

Sistema: https://ccargocargas.vercel.app — reteste logado como ADMIN em 16/12/2026, 10h10–10h23, e reteste deslogado em 16/12/2026, 10h23–10h26 (America/Sao_Paulo). O perfil de operador de coleta (e-mail yahoo.com.br) **não foi testado** porque o e-mail completo ainda não foi informado; nenhuma conclusão deste arquivo vale para a tela desse operador.

**Placar resumido:** papel imutável, trava de etapas, fila de divergências, identidade/gestão, validações e acesso melhoraram de forma real. Quase todos os blocos ficaram parciais. O bloco de desfazer/velocidade de bipagem continua não corrigido. O problema mais grave agora é outro: **carga com divergência aberta conclui exibindo “100% OK”**.

---

## 1. Princípio desta rodada

O sistema nunca pode atestar que uma conferência bateu quando ela não bateu. Status exibido, selo do dashboard, fila de divergências e relatório precisam contar a mesma história, derivada dos mesmos dados. Falsa confiança é pior que ausência de sistema, porque o cliente passa a confiar num relatório errado e perde o prazo de regularização — exatamente a dor que o CCargo quer eliminar.

## 2. O que melhorou e deve ser preservado

- **Papel não é mais sobrescrito:** esperado 10, origem 9 → campo do papel travado em 10, sem botão de “bateu”; caminho foi “Registrar Divergência e Liberar Caminhão”, com ocorrência “Falta na Coleta (Papel × Origem)”, autor e data/hora.
- **Etapas travaram por URL direta:** conferência de chegada antes da liberação recusada com mensagem clara; bipagem na origem após liberação e após conclusão recusada; carga vazia exige confirmar que está vazia e justificar; reabertura exige motivo.
- **Divergência de coleta entrou na fila**, com idade, autor e status; divergência de transporte pôde ser resolvida com parecer de supervisor; há compartilhar por WhatsApp, copiar resumo e imprimir/PDF.
- **Observação da descarga persistiu** após recarregar e apareceu no relatório; fluxo feliz 10/10/10 concluiu “100% OK” com auditoria de criação, liberação, aprovação visual e conclusão.
- **Identidade e gestão:** nome + papel ADMIN + “Sair do sistema” no cabeçalho; papéis de equipe (conferente de origem, conferente de destino, supervisor, admin); editar, cancelar com motivo, excluir, reabrir com motivo, desativar cliente/produto.
- **Validações:** placa “123”, DUN-14 “123”, quantidade 0 e SKU duplicado barrados com mensagens claras em português; carga duplicada avisa antes de criar.
- **Caixa errada sinalizada sem somar:** código conhecido fora do esperado mostrou “CAIXA NÃO PERTENCE A ESTA CARGA!” e código desconhecido mostrou “CÓDIGO DESCONHECIDO!”, nenhum dos dois somou. “Descartar” fechou o painel de forma consistente nas repetições.
- **Acesso/cadastro:** 404 em português com “Voltar ao login”; “Esqueci minha senha” em link direto que sobrevive a recarregar, com resposta que não revela se a conta existe; mostrar/ocultar senha; cadastro avisando aprovação obrigatória por supervisor antes do envio; modo cadastro sobrevivendo a recarregar; placeholder “Ex: João Operador”; senha mínima de 8 com letras e números, com senha só de números barrada; e-mail já existente sem falso sucesso e sem deixar a senha inventada preenchida no login; senha errada com mensagem genérica igual para e-mail existente e inexistente; erros observados em português.
- **UX:** navegação com rótulos (Início/Buscar/Catálogo/Coleta), filtros por texto/cliente/status, rascunho de nova coleta recuperado ao recarregar, “Consultar” vazio com retorno visível e coluna Saldo visível no retrato.
- Dados de teste das rodadas anteriores já tinham sido limpos antes deste reteste.

## 3. Bloqueadores

### 3.1 Nunca mostrar “100% OK” com divergência aberta

**Evidência:** a carga `RETESTE2-MUSE-1612-FALTA-COLETA` (papel 10, origem 9, divergência −1 ainda aberta/em tratativa na fila) e a carga `RETESTE2-MUSE-1612-FELIZ` (caixa a mais, +1, divergência aberta) foram concluídas exibindo **“Concluída (100% OK)”** e **“OK ✓”** no dashboard. Quem olha rápido conclui que está tudo certo, com a divergência aberta por baixo. Além disso, a divergência de transporte já resolvida continuou listada em “Cargas com Divergência Registrada (1)”, embora não aparecesse mais na fila.

- [ ] Status e selo da carga são **derivados** de papel × origem × destino e do estado das divergências; nenhum caminho de conclusão pode gravar ou exibir “100% OK” se houver diferença entre as três quantidades ou divergência aberta/em tratativa.
- [ ] Carga concluída com divergência aparece como concluída **com divergência** (rótulo e cor próprios) no dashboard, na lista, no relatório e na consulta, até a divergência ser resolvida com parecer.
- [ ] Divergência resolvida sai das listas de divergência ativa/registrada ou aparece nelas explicitamente como resolvida, sem inflar contador de pendências.
- [ ] Dashboard, fila, relatório e consulta derivam da mesma fonte; nenhuma tela pode mostrar “OK” enquanto outra mostra divergência aberta para a mesma carga.
- [ ] Teste automatizado cobrindo: falta na coleta, falta no transporte e caixa a mais, cada um concluído, nenhum exibindo “100% OK” antes da resolução.

**Critério de aceite:** repetir os três casos (10/9, 10/10/9 e +1) e nenhum exibir “100% OK” nem “OK ✓” em nenhuma tela enquanto a divergência estiver aberta; após resolver com parecer, o status muda de forma consistente em todas as telas.

### 3.2 Desfazer e velocidade de bipagem

**Evidência:** “Desfazer Última Leitura” continuou sem desfazer — 9/10 permaneceu 9/10 após clicar e recarregar; em vários momentos o botão ficou desabilitado após recarregar/sincronizar. Em 10 bipagens rápidas o total ao vivo ficou 0/10 durante a sincronização e só apareceu certo após recarregar. Em outra carga, 9 bipagens rápidas mostraram 5, depois 8 após recarregar, com “1 leitura aguardando sincronização” travada mesmo clicando em “Reenviar agora”; só chegou a 9 após novo recarregamento, com o aviso de fila ainda visível.

- [ ] “Desfazer última leitura” remove de fato a última bipagem, atualiza o total na hora, confirma visualmente o que foi desfeito e permanece desfeito após recarregar. Se não houver leitura para desfazer, explicar por quê em vez de só desabilitar.
- [ ] Bipagem em sequência rápida atualiza o total exibido a cada leitura, sem exigir recarregar e sem perder leitura enquanto outra sincroniza.
- [ ] Fila de sincronização/offline: leitura pendente é visível com quantidade, “Reenviar agora” realmente reenvia ou mostra o erro, e o aviso some quando a fila esvazia. Nenhuma leitura pode ficar travada silenciosamente.
- [ ] Se uma leitura falhar, avisar na hora qual código falhou e o que o operador deve fazer.
- [ ] Foco volta automaticamente ao campo de leitura após cada bipagem e após cada ação da tela, sem exigir toque; o aviso “Clique aqui para focar o leitor” não pode ser o comportamento normal.
- [ ] Teste automatizado ou roteiro reproduzível de 10 leituras rápidas + 1 desfazer, com totais conferidos sem recarregar e após recarregar.

**Critério de aceite:** bipar 10 caixas em sequência rápida e ver 10 sem recarregar; desfazer uma e ver 9 na hora e após recarregar; simular falha de sincronização e conseguir reenviar pela própria tela, sem aviso preso.

### 3.3 Quantidade do papel obrigatória

**Evidência:** o papel informado não é mais sobrescrito, mas continua opcional. Foi criada a carga `RETESTE2-MUSE-1612-VALID` sem nenhum item esperado e sem nenhum aviso; o formulário ainda sugere informar depois, na conferência final. Sem papel informado, a conferência em três vias não existe.

- [ ] Informar a quantidade esperada (papel) é obrigatório para iniciar/liberar a coleta, visível no fluxo de criação, sem texto incentivando deixar para depois.
- [ ] Se a operação realmente tiver caso sem papel, esse caminho exige marcação explícita “sem papel” com justificativa e registro de quem autorizou — nunca é o padrão silencioso.
- [ ] Sem esperado e sem justificativa de “sem papel”, o servidor recusa liberar como “bateu” por qualquer caminho, inclusive URL direta e API.

**Critério de aceite:** tentar criar/liberar carga sem esperado e sem justificativa e ser barrado com mensagem em português; com esperado informado, o fluxo segue e o papel permanece imutável.

### 3.4 Quantidade negativa e demais validações restantes

**Evidência:** quantidade “-5” continuou virando **+5** tanto na lista de itens esperados quanto no lançamento de palete fechado, que somou 5 caixas de verdade. Carga duplicada agora avisa, mas oferece “Criar mesmo assim” sem exigir motivo nem perfil.

- [ ] Quantidade somente inteiro positivo em **todos** os campos numéricos do sistema: negativo, zero, decimal ou texto gera erro claro no campo e nada é gravado. Conversão silenciosa de “-5” para 5 é proibida; revisar todos os campos, não só os dois onde falhou.
- [ ] “Criar mesmo assim” para número de carga duplicado exige motivo registrado e, se a regra do dono do produto for essa, perfil supervisor; a carga criada por exceção fica marcada como tal no histórico.
- [ ] Todo erro de validação em português, junto ao campo, dizendo o que corrigir — incluindo os vazamentos da seção 4.

**Critério de aceite:** repetir “-5” e 0 na lista de esperados e no palete fechado e nada ser gravado; duplicar número de carga e só conseguir criar pela exceção formal registrada.

### 3.5 Vincular código, Palete OK e caixa errada

**Evidência:** caixa que não pertence à carga e código desconhecido agora são sinalizados sem somar — bom. Mas não há botões “Separar a caixa” ou “Chamar o supervisor”. “Vincular código ao produto” somou +1 imediatamente e vinculou o código antes de qualquer revisão; só depois o relatório mostrou “Cadastro na bipagem • pendente de revisão”. “Palete P-01 OK” não produziu confirmação nem efeito visível em vários testes no destino. O “OK Visual” de item na tela de bipagem somou todos os 11 sem modal de confirmação, embora as versões de carga/detalhe tenham modal e autor.

- [ ] Código desconhecido ou caixa fora da carga oferece decisão simples em linguagem de operação: “Separar a caixa” e “Chamar o supervisor”, registradas com autor e data/hora. Operador leigo não cadastra nem vincula produto.
- [ ] Vincular código exige supervisor ou fica pendente **sem somar** até a revisão ser aprovada; o vínculo não se torna definitivo antes da aprovação.
- [ ] “Palete OK”: ou confirma com resumo (palete, quantidade), efeito imediato e registro de quem confirmou — ou sai da interface. Nenhuma ação silenciosa.
- [ ] “OK Visual” tem o mesmo comportamento em todas as telas: confirmação com resumo antes de aplicar, efeito imediato e autor registrado. Somar tudo sem confirmação é proibido.

**Critério de aceite:** bipar código desconhecido e caixa fora da carga e conseguir separar/chamar supervisor sem somar; vincular só soma após aprovação; Palete OK e OK Visual confirmam, mostram efeito e registram autor, ou não existem mais.

### 3.6 Auditoria e gestão restantes

**Evidência:** editar a carga antes da liberação salvou o motorista, mas não gerou registro de auditoria da edição. O botão “Editar” continua visível após liberação e após conclusão. O rascunho da nova coleta é recuperado ao recarregar, mas não é limpo depois de criar a carga, com risco de reutilização acidental.

- [ ] Toda edição gera registro de auditoria: quem, quando, campo, valor anterior e novo.
- [ ] Após liberação/conclusão, editar só por supervisor com motivo e auditoria, ou o botão some com explicação da regra; nunca edição livre de etapa encerrada.
- [ ] Rascunho de nova coleta é limpo após criar a carga com sucesso; rascunho recuperado é identificado como rascunho, com opção clara de descartar.

**Critério de aceite:** editar e ver o registro na trilha; tentar editar carga liberada/concluída como operador comum e ser recusado; criar carga, recarregar e não encontrar o rascunho antigo preenchido.

## 4. Acesso, textos e UX restantes

**Evidência:** logout encerrou a sessão, mas o dashboard continuou visível na observação seguinte; só ao navegar de novo caiu no login. Clicar no logo continua descartando o `redirectTo`. Login vazio ou com e-mail malformado não dá mensagem específica do campo, só o genérico “E-mail ou senha inválidos.”; cadastro com nome preenchido e e-mail vazio cai numa mensagem genérica. Ainda vazam textos em inglês (“in_progress”, “Please fill out this field.”), “Pallet List” mistura com “Palete”, o placeholder da bipagem aparece cortado na primeira letra e textos da fila de divergências aparecem truncados.

- [ ] “Sair do sistema” navega imediatamente para o login e limpa a tela de dados operacionais; nenhum conteúdo da operação fica visível após sair, em especial em aparelho compartilhado.
- [ ] Logo preserva o redirecionamento pós-login (`redirectTo`).
- [ ] Login e cadastro validam campo vazio/malformado com mensagem específica em português junto ao campo, sem perder a mensagem genérica para senha errada.
- [ ] Nenhum texto em inglês para o usuário: status, validação do navegador e erros do provedor traduzidos. Terminologia consistente: sempre “palete”.
- [ ] Placeholder da bipagem e textos da fila legíveis sem corte/truncamento no celular; quando truncar for inevitável, o texto completo é acessível ao tocar.

**Critério de aceite:** sair e cair no login na hora, sem dados visíveis; logo a partir de `/login?redirectTo=%2Fdashboard` preserva o destino; campos vazios/malformados com mensagem própria em português; varredura das telas principais sem inglês nem “Pallet”.

## 5. Operador de coleta: não testado nesta rodada

A tela do operador de coleta **não foi avaliada** porque o perfil yahoo.com.br não pôde ser acessado sem o e-mail completo. A tela do ADMIN continua sendo uma tela de gestão completa — fila, filtros, Etapa 1, Etapa 2, divergências, catálogo, equipe e jargões como SKU, DUN-14, De-Para, consolidado, ocorrência e parecer, tudo junto. Isso é aceitável para supervisor, mas não prova nada sobre a experiência de quem bipa.

Continuam valendo, até prova em contrário no perfil do operador, os critérios da seção 8 do checklist v2:

- [ ] Operador da origem vê só o nome dele, o cliente dele, botão grande “Iniciar coleta” e as coletas dele; não vê outros clientes, catálogo, dashboard geral nem fila de divergências.
- [ ] Operador do destino vê só cargas aguardando chegada e botão grande “Conferir chegada”; não vê criação de coleta nem catálogo.
- [ ] Tela de bipagem enxuta: palete atual, “37 de 40 caixas, faltam 3” em fonte grande, último item bipado e só “Desfazer última” e “Finalizar palete/carga” como ações principais.
- [ ] Som/vibração diferentes para leitura aceita, código desconhecido e erro; botões grandes para uma mão, luva e luz forte.
- [ ] Linguagem de operação nas telas do operador; jargão restrito a supervisor/catálogo/relatório.
- [ ] Critério prático: pessoa que nunca viu o sistema, logada como operador, conclui “registre esta coleta” e “confira a chegada desta carga” sem perguntar onde clica, incluindo caixa faltando e código desconhecido.

## 6. Não provado — demonstrar, não presumir

Estes itens não falharam; eles simplesmente não puderam ser observados. Declarar como não testado no relatório final se continuarem sem demonstração:

- [ ] Conta externa real cadastrada fica de fato sem acesso a dados operacionais antes da aprovação do supervisor. A tela promete aprovação obrigatória, mas o e-mail fictício foi rejeitado antes de entrar, então o bloqueio não foi observado acontecendo.
- [ ] “Esqueci minha senha” de ponta a ponta: entrega do e-mail, link de redefinição, troca de senha e novo login, numa conta de teste.
- [ ] Erro de limite de envio do provedor de autenticação traduzido para português, sem erro cru.
- [ ] Layout de celular das telas deslogadas e do operador; som/vibração da bipagem; câmera real e comportamento com internet ruim em aparelho real.
- [ ] Permissões de reabertura, cancelamento, edição pós-liberação e vínculo de código para perfil não-admin (operador comum deve ser recusado).

## 7. Dados deste reteste e roteiro de entrega

Dados criados em 16/12/2026, para limpar ou manter identificados como teste, sem tocar em nenhum outro dado:

- Cargas concluídas: `RETESTE2-MUSE-1612-FALTA-COLETA` (10/9, divergência −1 aberta/em tratativa), `RETESTE2-MUSE-1612-FELIZ` (+1, divergência aberta), `RETESTE2-MUSE-1612-FELIZ-OK` (10/10/10), `RETESTE2-MUSE-1612-FALTA-TRANSPORTE` (10/10/9, divergência resolvida).
- Carga `RETESTE2-MUSE-1612-VALID` cancelada com motivo.
- Cliente `RETESTE2-MUSE-1612 CLIENTE DESCARTAVEL` (RT1612) e produto SKU `RETESTE2-MUSE-1612-DESC` desativados; código desconhecido `000999` foi vinculado a esse produto durante o teste de “Vincular”.

Execute o roteiro ao final e reporte cada cenário com evidência (tela, mensagem exata, números antes/depois). Cenário não executado é declarado não testado, com motivo.

1. **Status honesto:** falta na coleta, falta no transporte e caixa a mais, concluídos → nenhum “100% OK” em nenhuma tela com divergência aberta; após resolver, status consistente.
2. **Desfazer e velocidade:** 10 bipagens rápidas com total certo sem recarregar; desfazer uma e o total cair e permanecer; fila de sincronização reenviável sem aviso preso.
3. **Papel obrigatório:** sem esperado e sem justificativa “sem papel”, não libera como “bateu” por nenhum caminho.
4. **Validações:** “-5” e 0 em esperados e palete fechado sem gravar nada; duplicidade de carga só pela exceção formal.
5. **Caixa errada:** separar/chamar supervisor sem somar; vincular só soma após aprovação; Palete OK/OK Visual com confirmação, efeito e autor.
6. **Gestão:** edição com auditoria; edição pós-liberação recusada para operador comum; rascunho limpo após criar.
7. **Acesso:** logout caindo no login na hora; logo preservando `redirectTo`; mensagens de campo em português; nenhum inglês nas telas principais.
8. **Operador leigo:** teste com pessoa que nunca viu o sistema nos perfis de origem e destino, registrando tempo, erros e dúvidas.
9. **Não provados da seção 6:** demonstrar cada um ou declarar não testado.
10. **Regressão:** fluxo feliz 10/10/10, papel imutável, travas por URL direta, fila de divergências, cadastro com aprovação e mensagem de e-mail existente continuam funcionando como na seção 2.

**Formato do relatório final da implementação:**

| Item | Status (feito/parcial/não feito/não testado) | Evidência (cenário do roteiro + resultado observado) |
|---|---|---|
| 3.1 Status nunca “100% OK” com divergência | | |
| 3.2 Desfazer e velocidade de bipagem | | |
| 3.3 Papel obrigatório | | |
| 3.4 Validações restantes | | |
| 3.5 Vincular/Palete OK/caixa errada | | |
| 3.6 Auditoria e gestão | | |
| 4. Acesso, textos e UX | | |
| 5. Operador de coleta | | |
| 6. Não provados demonstrados | | |
| 7. Limpeza dos dados de teste | | |

Incluir ainda: migrações de banco e se são reversíveis; testes automatizados criados, especialmente os que reproduzem “100% OK” com divergência, desfazer que não desfaz e “-5” virando +5; decisões tomadas por conta própria; e pendências do dono do produto (quem informa a quantidade esperada, quem recebe alerta de divergência e por qual canal, uso de lacre numerado, foto de avaria obrigatória ou opcional, prazo típico de regularização com o cliente).

---

*Documento gerado a partir do reteste de 16/12/2026 (ADMIN logado + deslogado). A visão do operador de coleta será acrescentada quando esse perfil for testado. Ao concluir esta rodada, o sistema será retestado com o roteiro da seção 7, cenário por cenário.*
