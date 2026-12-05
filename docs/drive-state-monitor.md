# Monitor de estados de Synapse

La lógica vive en este repositorio. El proceso de servicio usa las conexiones existentes de Hermes y consulta Drive cada cinco minutos mediante una cuenta de servicio con permiso de lectura. No depende de un modelo ni de eventos copiados a mano.

`SYNAPSE_DRIVE_MONITOR_CONFIG` apunta a un JSON privado con `folder_id`, `state_directory`, `drive_credentials_file`, `hermes_env_file`, `node_binary` y `projects`. El registro `projects` se indexa por ID real de Drive y contiene `project_name`, `synapse_project_id` confirmado y, para clientes, `organization_slug`, `project_slug` y opcionalmente `control_project_id`. La configuración de un cliente incluye `client_sections` y `client_next_action_section`, títulos exactos de secciones revisadas de su estado. Los selectores identifican la fuente. El documento se mantiene únicamente en Drive.

Un proyecto sin registro queda bloqueado individualmente. El monitor no crea proyectos ni adivina slugs. Las secciones internas se proyectan como resumen, pendientes y próxima acción explícita. Los porcentajes se aceptan solo si el campo está expresado en el documento. Los hitos, bloqueos y métricas pueden venir en un bloque JSON `synapse-state`; los hitos exigen identificador y fecha con zona, y las métricas exigen valores total y alcanzado. Las tareas sin fechas se guardan como pendientes documentales y no reciben fechas o estado inventados. Cada hito y bloqueo usa una referencia externa estable.

Antes de escribir se comprueban los metadatos, la pertenencia a la carpeta y dos descargas con el mismo hash. Después se vuelve a leer Synapse y, si corresponde, el borrador de Dmente Control. Solo un ciclo completo guarda el checkpoint. Los reintentos conservan la clave `file_id + modifiedTime + content_hash`. Los eventos `project_state_uploaded` quedan en el directorio privado `events`; el mismo worker actúa como consumidor determinista con la identidad de servicio de Hermes para crear `client_draft`. Este servicio no llama al endpoint de publicación ni a WhatsApp.

El checkpoint y los eventos tienen permisos privados. Un bloqueo SQLite evita ejecuciones concurrentes y se libera incluso si termina el proceso. Un archivo sin cambios no genera salida. Los errores se registran una vez por versión y código, sin contenido documental ni cuerpos de respuesta remotos.

Validación local con `node --check scripts/drive-state-to-synapse.mjs`, `node --check scripts/monitor-drive-states.mjs` y `node --import tsx --test tests/drive-state-monitor.test.ts`. El proyecto conserva `npm test`, `npm run build` y `npm run server:check`.

Despliegue explícito del worker mediante `SYNAPSE_DRIVE_MONITOR_CONFIG=/ruta/config.json bash scripts/deploy-drive-state-monitor.sh`. El servicio se llama `synapse-drive-state-monitor`, con timer de usuario de systemd. La instalación usa Python 3 y el Node definido en la configuración. El JSON y las credenciales quedan fuera de Git.
