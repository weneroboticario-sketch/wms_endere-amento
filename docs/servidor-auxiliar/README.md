# Servidor auxiliar do WMS Endereçamento

## Inventário e escopo

| Componente | Estado observado |
|---|---|
| Supabase operacional | Projeto bzqulgdtfpcmkyaldssy. Fonte oficial de saldos, autenticação e permissões. |
| Arquivo no Supabase | wms_archive.stock_batches, move_stock e restore_stock existem. As rotinas precisam de revisão antes de uso. |
| Backup anterior | Cópia local das posições, lotes de importação e histórico de Cron restaurada em PostgreSQL isolado. Cobertura parcial. |
| Guardian | Monitor do GitHub Actions já existente. As últimas execuções agendadas verificadas registraram timeouts do Supabase. |
| Importação | A produção já evita regravação de posições idênticas ao retomar um lote. A carga completa ainda utiliza transações separadas. |
| Instalação Android | Aguardando inventário do dispositivo. Pacotes, serviços, configurações e agendamentos anteriores foram preservados. |

O celular inicia conexões de saída quando estiver disponível. O aplicativo publicado continua acessando o Supabase diretamente. O diretório edge-server é independente do build web.

## Diagnóstico do aparelho

Transfira apenas o script diagnostico.sh ao aparelho e execute o comando a partir do diretório onde você o salvou:

```sh
bash ./diagnostico.sh
```

O relatório mostra os pacotes e os diretórios conhecidos, além de indicadores de armazenamento. A saída pode ser compartilhada para definir a instalação que será reaproveitada. Confirme no próprio aparelho a bateria, as permissões do Termux:Boot e a situação das rotinas antes de habilitar agendamentos. O script não inicia serviços.

## Backup e restauração de estoque

O exportador requer PostgreSQL cliente compatível com a versão do Supabase, Bash, Node e age. A conta de backup precisa de acesso dedicado de leitura às duas tabelas e ao schema public. A emissão dessas permissões é uma etapa separada. Credenciais administrativas do aplicativo ficam fora do aparelho.

Configure PGHOST, PGUSER, PGPASSFILE, PGSSLROOTCERT, WMS_AGE_RECIPIENT e WMS_BACKUP_DIR no perfil local. O destinatário do age é a chave pública. Guarde a identidade privada separadamente, em local protegido. Use o certificado obtido em Database Settings no painel do Supabase.

```sh
bash edge-server/backup/exportar-estoque.sh
```

Copie o arquivo criptografado e o manifesto para um meio independente. Compare a segunda cópia antes de restaurar. Arquivos distintos no mesmo disco não comprovam independência do armazenamento.

```sh
node edge-server/backup/manifest.mjs verificar manifest.json stock.dump.age /copia/stock.dump.age
```

Configure WMS_LOCAL_PORT, WMS_LOCAL_USER, WMS_LOCAL_PASSFILE e WMS_AGE_IDENTITY para um cluster PostgreSQL local dedicado. O script cria um banco com nome único em loopback. Ele restaura tabelas, dados e índices selecionados, e imprime contagens e somas para conferência.

```sh
bash edge-server/backup/restaurar-teste.sh manifest.json stock.dump.age /copia/stock.dump.age
```

A validação de conteúdo compara os totais obtidos com a origem no momento da exportação. Consulte o histórico de lotes e preserve os IDs originais. O manifesto registra a integridade do arquivo criptografado. A confirmação de restauração e de uma segunda mídia precisa de evidências próprias.

A recuperação integral exige também schema, funções, permissões, RLS, configurações do Auth, objetos do Storage e rotinas gerenciadas. As tabelas abrangidas por este procedimento são posições e lotes de importação. Use a cópia de Cron restaurada anteriormente como referência para as rotinas.

## Operação e rollback

Nesta etapa, retirar os scripts do aparelho interrompe apenas as tarefas manuais do auxiliar. Preserve as cópias criptografadas, seus manifestos e a chave de recuperação. Se a restauração falhar, preserve os artefatos e o erro, e mantenha a fonte oficial no Supabase.

Os lotes de limpeza de produção estão pausados após timeouts na resolução de login. Nenhum script deste diretório executa a retirada de dados da origem. A liberação futura exige estabilidade do login, cópia restaurada e comparada, segunda mídia independente e autorização do lote.

## Próximas verificações

O diagnóstico do aparelho define a escolha do armazenamento e dos agendamentos. A sincronização incremental deve considerar cursor composto, checkpoint transacional, reconciliação e eventos explícitos de exclusão antes de habilitar cópias automáticas. O painel administrativo deve usar autenticação, autorização e auditoria, com os estados reais do aparelho e sem exposição do PostgreSQL.

## Réplica incremental local

O módulo edge-server/sync/replica.mjs usa SQLite do Node 24. Cada lote aplica as alterações e avança o checkpoint na mesma transação. A réplica mantém a sequência por depósito, aceita repetição já confirmada, trata exclusões explícitas e rejeita lacunas. O arquivo SQLite deve permanecer no armazenamento privado do Termux.

O contrato exige um fluxo autenticado e imutável com sequência contígua **por depósito**. O produtor remoto, as permissões e o bootstrap com snapshot consistente ainda precisam ser implementados. Uma lacuna interrompe a aplicação local e exige reconciliação antes de avançar. Essa réplica serve para consulta auxiliar, sem publicar saldos.

## Pacote instalável no POCO C65

Transfira instalar-wms-edge.sh para Downloads e permita acesso aos arquivos no Termux. Execute:

```sh
bash ~/storage/downloads/instalar-wms-edge.sh
```

O instalador usa o Node e o flock existentes ou instala os pacotes correspondentes quando ausentes. Ele valida o SQLite integrado antes de criar o diretório privado. Uma instalação anterior reconhecida interrompe o procedimento. O aplicativo Termux:Boot precisa estar instalado separadamente, ser aberto ao menos uma vez e ter permissão para iniciar em segundo plano. O script instala um único gancho de boot e inicia o supervisor sem esperar a próxima reinicialização.

A API escuta em 127.0.0.1:8686 e exige o token local. Apenas consultas são aceitas. Use o diagnóstico do Guardian no próprio aparelho, sem mostrar o token:

```sh
WMS_EDGE_DATA="$HOME/.local/share/wms-edge/data" node "$HOME/.local/share/wms-edge/guardian-local.mjs"
```

A origem HTTPS de eventos e a chave pública age precisam ser aprovadas e configuradas em data/config.json. A instalação deixa pull.enabled e backup.enabled como false. Quando habilitado, o pull usa data/pull.token e o contrato do fluxo por depósito descrito acima. O backup usa o age instalado no aparelho, mantém o arquivo criptografado e grava um checksum. Durante a criptografia, a cópia SQLite temporária fica no diretório privado. Proteja a identidade age em outro lugar e valide a restauração e a segunda mídia antes de depender da cópia.

O Guardian público continua monitorando o site e o Supabase. A sondagem local do celular fica disponível no Termux. Um monitor externo do aparelho exige um canal de heartbeat de saída autorizado. A API local permanece em loopback.

## Piloto HTTPS sem dependência do computador

A função wms-edge-captacao-vdcg valida um token próprio antes de consultar o projeto WMS. A consulta é GET, restrita a até 25 IDs autorizados, Captação VDCG e posições ativas. Os filtros de origem e depósito são fixos no servidor. A chave administrativa usada pelo Supabase fica no ambiente da função. O POCO recebe apenas o token exclusivo do piloto.

O cliente watch-capture-internet.mjs espera a credencial em data/internet-vdcg.token. Ele mantém internet-vdcg.sqlite separado do piloto USB, consulta a cada 15 minutos após sucesso e usa espera progressiva em falhas. Uma falha preserva a réplica. No retorno da conexão, apenas diferenças são aplicadas ao SQLite. Posições que deixam de aparecer são retiradas apenas da réplica local.

Para ativar em produção, conferir a cota do projeto, configurar o hash SHA-256 do token e a lista de IDs autorizados, publicar a função no projeto WMS e provisionar a credencial no perfil privado do Termux. O agendamento no próprio POCO deve usar um único processo com flock. Só desative a tarefa USB depois da validação por Wi-Fi e rede móvel. A etapa atual não ativa nenhum desses serviços em produção.
