# Fase 3 — Prontidão operacional

**Objetivo:** consolidar a loja existente e validar a operação completa antes de ampliar campanhas ou automações.

## Escopo de execução

1. **Base e deploy**
   - [ ] Confirmar branch de referência e diferença entre preview e produção.
   - [ ] Executar build Vercel com as variáveis de ambiente configuradas.
   - [ ] Confirmar que os assets aprovados da Suh são baixados e passam pelo SHA-256.
   - [ ] Conferir se a versão testada é a mesma commit publicada.

2. **Supabase e segurança**
   - [ ] Confirmar migrations aplicadas, incluindo as tabelas do Financeiro.
   - [ ] Revisar RLS em perfis, pedidos, pagamentos, recibos e lançamentos financeiros.
   - [ ] Confirmar que somente o papel administrativo confiável pode criar/editar vendas manuais e despesas.
   - [ ] Testar que um cliente não consegue ler pedidos ou recibos de outro cliente.
   - [ ] Confirmar bucket privado e links de download temporários/privados.

3. **Pedido e atendimento**
   - [ ] Criar pedido de teste com conta de cliente.
   - [ ] Confirmar que o pedido aparece no admin e na conta do cliente.
   - [ ] Testar transição de status e mensagens do fluxo WhatsApp.
   - [ ] Testar cancelamento, pedido expirado e pagamento parcial.

4. **Financeiro**
   - [ ] Conferir pagamentos confirmados importados do fluxo de pedidos.
   - [ ] Registrar uma venda manual de teste e validar o total.
   - [ ] Registrar despesa paga e despesa pendente; conferir o tratamento no resultado.
   - [ ] Conferir formas de pagamento, filtros por período e limites de datas locais.
   - [ ] Gerar PDF e conferir período, totais, detalhes e identidade visual.
   - [ ] Garantir que um pagamento parcial não marque o pedido como totalmente pago e não duplique receita.

5. **Experiência**
   - [ ] Testar loja e admin em iPhone/Android e desktop.
   - [ ] Confirmar que a idade não é solicitada dentro de /admin e /conta.
   - [ ] Confirmar que a Suh permanece transparente e sem retângulo preto.
   - [ ] Testar teclado, foco, mensagens de erro e estados vazios.

## Smoke test local

Executar sem credenciais ou acesso ao banco:

```sh
sh scripts/phase3-smoke-check.sh
```

O teste valida sintaxe JavaScript/Shell e invariantes estruturais do código. **Não** substitui o build completo, testes de RLS, testes de navegador ou verificação do deploy.

## Gate de conclusão

A fase só pode ser considerada concluída quando os itens críticos de segurança, pedidos e Financeiro forem testados em ambiente de preview com dados de teste, e o mesmo commit tiver sido validado para produção. Não publicar automaticamente a partir desta branch.
