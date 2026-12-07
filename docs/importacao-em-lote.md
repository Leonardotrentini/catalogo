# Importação em lote — integração do catálogo

## Comportamento

Somente contas com perfil `super_admin` e `is_active = true` podem usar a importação por pastas ou pelo ZIP do preparador. Os botões ficam em Produtos. A importação ZIP não depende de uma variável de modo local. Contas comuns mantêm o cadastro e a edição manual de produtos.

Antes dos uploads, a interface consulta `GET /api/catalog/products/import`. Cada produto é gravado por `POST` na mesma rota, que revalida o usuário autenticado e o perfil atual no banco. Alterar metadados pessoais não concede acesso. As gravações mantêm as políticas RLS do usuário; a rota não utiliza uma chave administrativa.

Pastas: um TXT e fotos PNG/JPG/WebP por produto; limite de 300 arquivos e 200 MB por lote, texto até 1 MB e imagem até 8 MB. ZIP: formato original `vesto.prepared-catalog.v1` exportado pelo preparador, até 128 MB, 200 produtos e 16 MB por imagem. Não recomprimir o ZIP. A prévia exige seleção e confirmação do catálogo de destino antes de gravar.

A origem é preservada em `products.prepared_data`. Um índice único por catálogo e `sourceId` impede repetir o mesmo produto importado, inclusive em tentativas concorrentes. A interface também sinaliza nomes já existentes. Importar não atualiza produtos existentes e não publica o catálogo. Linhas concluídas não são reenviadas na retomada; se fechar a página após uma falha, abra novamente o pacote e confira os produtos existentes.

As faixas de preço exibem a venda desde uma unidade e preservam limites máximos revisados. A regra existente de desconto pela quantidade total de peças do pedido foi mantida. Produtos importados pelo ZIP bloqueiam o envio do pedido para quantidades fora das faixas confirmadas. Estampas sortidas não geram seletores de cor.

As mesmas restrições agora valem para tabelas com limites importadas por TXT e para cópias de produtos. A identidade de importação não controla a restrição comercial: copiar um produto remove sua origem, mas preserva os máximos. O editor valida faixas antes de enviar imagens ou salvar: a tabela deve começar em uma unidade e não pode ter lacunas, sobreposições ou ficar vazia. Os limites finais podem ser editados explicitamente; vazio na última faixa significa que o operador escolheu não ter limite final. A faixa inicial usa o mesmo preço normal do produto.

## Banco e ordem de implantação futura

Esta documentação não autoriza publicação nem alteração de banco remoto.

Antes de implantar, comparar com a branch atual do repositório original, revisar eventuais conflitos, confirmar como o ambiente rastreia migrações e fazer backup do banco de destino. Inspecionar se já existem a coluna, o índice e as policies abaixo; não presumir que o banco remoto está igual ao local.

Aplicar somente as migrações desta funcionalidade, nesta ordem:

1. `supabase/migrations/20261203211447_prepared_catalog_import.sql`: adiciona `prepared_data` e índice único por catálogo/origem; não altera as policies de produtos.
2. `supabase/migrations/20261204204411_restrict_profile_privilege_updates.sql`: substitui a atualização do próprio perfil por atualização exclusiva de superadministradores ativos. Perfis contêm campos de autorização. As rotas administrativas atuais continuam gerindo contas pelo cliente privado do servidor.
3. `supabase/migrations/20261207173955_protect_product_import_origin.sql`: trigger invoker impede criação/alteração/remoção de `prepared_data` por contas comuns, inclusive pela Data API. Edições comerciais que preservam a origem continuam permitidas. Superadministradores ativos e o cliente administrativo privado do servidor podem definir a origem.
4. `supabase/migrations/20261207175257_check_product_import_readiness.sql`: função invoker verifica presença/ativação do índice, trigger de origem e policies de perfil. A rota responde 503 se a função estiver ausente ou as proteções não estiverem prontas. Assim, publicar código antes de preparar o banco não libera o importador prematuramente.

Depois, implantar o código e verificar o fluxo com superadministrador e cliente comum. Não é necessário criar variável de ambiente de importação nem instalar dependências novas. Permanecem as configurações de autenticação, banco e armazenamento do catálogo.

**Não usar o comando legado `npm run db:apply` para esta atualização.** Ele reaplica SQL antigo, não contempla estas migrações e recria `profiles_update_own`, reabrindo a alteração indevida de privilégios. Usar a ferramenta de migrações adotada no destino ou executar somente os quatro arquivos revisados, com acesso autorizado. Nunca reenviar o schema inteiro para adicionar esta funcionalidade.

## Reversão

Se a publicação apresentar problema, interromper novas importações e voltar o código à versão anterior. Manter a coluna e o índice: são aditivos e preservam os produtos já cadastrados. Manter a proteção de perfis; não restaurar a policy insegura para reverter a interface.

Produtos já importados não desaparecem ao reverter código. A versão antiga não entende `maxQty` e os bloqueios de faixas revisadas: antes de reabrir a venda desses produtos após uma reversão, revisar seus preços/limites ou mantê-los indisponíveis pelo procedimento já usado pela operação. Reversão de código não equivale a reversão de dados. Arquivos de imagem enviados antes de uma falha podem ficar sem produto associado; não apagá-los automaticamente, pois podem ser usados na retomada.

## Validação

Requer Node.js 22 ou superior para a suíte de testes (File/Request/Response nativos).

```powershell
node --test tests/*.test.mjs
npx tsc --noEmit
npm run build
```

O teste `importAccess.local.test.mjs` fica desabilitado por padrão. Para executá-lo, manter o aplicativo e o Supabase de testes locais ligados, definir `VESTO_LOCAL_DB_TESTS=1` e executar o arquivo. Ele recusa Supabase fora de loopback, usa `.env.local` e as credenciais já existentes de `.local/acessos.json`, cria seus próprios dados temporários e os remove ao final. Não enviar esses arquivos privados ao GitHub.

Validar: visitante bloqueado; cliente comum bloqueado na importação e autorizado no cadastro manual; superadministrador ativo autorizado; superadministrador inativo bloqueado; tentativa de autopromoção recusada; dados de origem e preços preservados; duplicidade rejeitada; botões de lote disponíveis somente ao superadministrador, sem variável local.

## Limites conhecidos

- Não há transação única para todo o lote: produtos anteriores a uma falha ficam cadastrados, e os restantes podem ser retomados.
- O formato ZIP aceito é o exportado pelo preparador, sem recompatação ou alterações manuais.
- Estoque não informado ainda entra como quantidade zero no catálogo e aparece como aviso na prévia. A regra de estoque ilimitado do projeto de preparação não foi implementada no catálogo; revisar a quantidade antes de vender.
- O índice garante unicidade de origem, não de nome. A prevenção por nome na interface não elimina uma corrida entre duas origens diferentes com o mesmo nome.
- O cadastro manual permanece acessível aos clientes; esta restrição controla os recursos de importação do aplicativo, não impede criar vários cadastros manuais.
- Produtos importados por TXT antes desta correção perderam os máximos no cadastro original; não é possível recuperá-los automaticamente sem consultar a fonte. Revisar as tabelas desses produtos usando o TXT original. Esta correção não altera silenciosamente os registros existentes.
