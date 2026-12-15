-- A API de comentários inclui sempre media_asset_id no INSERT, mesmo nos comentários só com texto.
GRANT INSERT (media_asset_id) ON impacta.comments TO impacta_app;
