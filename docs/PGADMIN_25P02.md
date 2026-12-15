# Resolver `25P02` ao instalar o schema da Impactaao no pgAdmin

O erro `25P02` aparece quando o pgAdmin continua a enviar instruções para uma transacção depois de uma instrução anterior ter falhado. O instalador `schema.sql` da Impactaao exige uma ligação como `impacta_migrator`; se for executado como `postgres` ou outro papel, a primeira instrução falha e as seguintes podem apresentar `25P02`.

## Corrigir a sessão

No Query Tool que mostra o erro, execute:

```sql
ROLLBACK;
```

Isto termina a transacção interrompida. Depois feche esse separador, abra o Query Tool na base de destino com o utilizador `impacta_migrator` e execute `schema.sql` uma vez.

Se ainda não criou os papéis de ligação, execute `provision-roles-pgadmin.sql` ligado à base `postgres` como superutilizador. Defina uma palavra-passe para `impacta_migrator` em **Login/Group Roles → Properties → Definition** e use-a ao abrir a ligação à base de destino.

## Confirmar antes de repetir uma instalação anterior

Este erro por si só não exige apagar nem recriar a base. A verificação de utilizador acontece antes das migrations. Se houve uma execução anterior, ou se a ligação caiu depois de começar a instalação, execute `diagnose-pgadmin.sql` e confirme que `impacta.users` e `public.impacta_schema_migrations` não indicam uma instalação parcial. Não remova tabelas se existirem dados a preservar.

## Bases local e produção

Mantém duas bases permanentes: `impacta_local` para desenvolvimento e `impacta_production` para a plataforma publicada. Testes podem criar uma base temporária. Uma terceira base de staging é opcional e só será necessária quando houver um fluxo separado de validação antes do lançamento.

O `25P02` é um erro de estado da sessão, não um erro de modelagem do esquema. O primeiro erro da transacção é a mensagem imediatamente anterior ao `25P02` no painel **Messages**.
