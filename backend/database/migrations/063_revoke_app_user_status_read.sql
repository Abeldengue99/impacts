-- O estado interno da conta só deve ser consultado pela ligação de autenticação.
-- O acesso em impacta_app não é necessário para a função pública de depoimentos,
-- que é SECURITY DEFINER, e expõe informação de controlo da conta.
REVOKE SELECT (status) ON impacta.users FROM impacta_app;
