# :soccer: LaLiga Status – Cloudflare Worker

Worker de Cloudflare que vigila listas públicas de IPs bloqueadas por operadores españoles y publica en este repositorio un estado simple (`blocked` / `unblocked`) en dos archivos:

- `laliga_status.json`: estado completo con campos de diagnóstico.
- `laliga_status.txt`: solo el estado en texto plano (`blocked` o `unblocked`).

Ambos archivos se regeneran automáticamente cuando cambian los datos de origen.

## Cómo funciona

1. Un **Cron Trigger** ejecuta el Worker una vez por minuto.
2. El Worker descarga en paralelo 6 archivos TXT (una IP por línea, IPv4 e IPv6):

| Etiqueta | URL |
|---|---|
| `movistar` | https://hayahora.futbol/estado/blocked-movistar.txt |
| `digi` | https://hayahora.futbol/estado/blocked-digi.txt |
| `vodafone` | https://hayahora.futbol/estado/blocked-vodafone.txt |
| `orange` | https://hayahora.futbol/estado/blocked-orange.txt |
| `masmovil` | https://hayahora.futbol/estado/blocked-masmovil.txt |
| `any` | https://hayahora.futbol/estado/blocked-any.txt |

3. Se ignoran líneas vacías, comentarios (`#`) y líneas que no sean una IP válida. Se eliminan duplicados.
4. Se filtran las IPs que pertenecen a rangos de **Cloudflare**.
5. Se calcula el **estado observado**:
   - `widelyBlockedIps`: IPs de Cloudflare presentes a la vez en `MIN_OPERATORS` o más operadores (movistar, digi, vodafone, orange, masmovil). El archivo `any` no cuenta como operador.
   - Si `widelyBlockedIps >= CLOUDFLARE_IP_THRESHOLD`, el estado observado es `blocked`; si no, `unblocked`.
6. **Antirrebote:** el estado oficial solo cambia tras `CONSECUTIVE_READS` lecturas consecutivas que coincidan con el nuevo valor. Así las fluctuaciones puntuales de las sondas no hacen oscilar el estado.
7. El Worker lee el JSON actual del repositorio (de ahí recupera el estado anterior y el contador), genera los nuevos archivos y hace commit **solo si algo ha cambiado**. El campo `feedLastUpdate` se ignora en esa comparación para no generar commits innecesarios.

Si falla la descarga de cualquiera de las 6 fuentes, el Worker lanza un error y **no modifica el repositorio**, para no publicar datos incompletos.

## Formato de salida

### `laliga_status.json`

```json
{
  "lastChangeAt": "2026-12-06T22:51:49.000Z",
  "lastChangeEpoch": 1796597509,
  "isBlocked": false,
  "state": "unblocked",
  "observedState": "unblocked",
  "cloudflareBlockedIps": 0,
  "widelyBlockedIps": 0,
  "feedLastUpdate": "2026-12-13T09:56:49.000Z",
  "pendingState": null,
  "pendingCount": 0
}
```

| Campo | Descripción |
|---|---|
| `lastChangeAt` / `lastChangeEpoch` | Momento del último cambio de estado oficial (ISO 8601 y epoch en segundos). |
| `isBlocked` | `true` si `state` es `blocked`. |
| `state` | Estado oficial publicado, tras aplicar el antirrebote. |
| `observedState` | Estado de la lectura actual, sin antirrebote. |
| `cloudflareBlockedIps` | IPs de Cloudflare distintas presentes en cualquiera de las listas. |
| `widelyBlockedIps` | IPs de Cloudflare bloqueadas simultáneamente en `MIN_OPERATORS` o más operadores. |
| `feedLastUpdate` | Última modificación de los datos de origen (cabecera `Last-Modified`; si no existe, la hora de la ejecución). |
| `pendingState` | Estado al que se quiere cambiar, o `null`. |
| `pendingCount` | Lecturas consecutivas acumuladas hacia `pendingState`. |

### `laliga_status.txt`

Una sola línea con `blocked` o `unblocked`.

## Configuración

Variables en `wrangler.toml`:

| Variable | Valor | Descripción |
|---|---|---|
| `GH_OWNER` | `tu-usuario` | Propietario del repositorio. |
| `GH_REPO` | `laliga-status` | Nombre del repositorio. |
| `GH_BRANCH` | *(opcional)* | Rama de destino; si no se define, la predeterminada. |
| `CLOUDFLARE_IP_THRESHOLD` | `5` | Nº mínimo de IPs para considerar bloqueo (`>=`). |
| `MIN_OPERATORS` | `2` | Nº mínimo de operadores en los que debe estar una IP. |
| `CONSECUTIVE_READS` | `3` | Lecturas consecutivas necesarias para cambiar el estado. |

Secreto (no se guarda en el código ni en el repositorio):

| Secreto | Descripción |
|---|---|
| `GITHUB_TOKEN` | Fine-grained Personal Access Token con permiso *Contents: Read and write* sobre este repositorio. |

Con el cron por minuto y `CONSECUTIVE_READS = 3`, un cambio de estado tarda unos 3 minutos en confirmarse.

### `wrangler.toml` de referencia

```toml
name = "laliga-status"
main = "src/index.js"
compatibility_date = "2026-12-01"
workers_dev = false

[triggers]
crons = ["* * * * *"]

[vars]
GH_OWNER = "tu-usuario"
GH_REPO = "laliga-status"
CLOUDFLARE_IP_THRESHOLD = "5"
MIN_OPERATORS = "2"
CONSECUTIVE_READS = "3"
```

`workers_dev = false` desactiva la URL pública `workers.dev`. El Worker solo se ejecuta por cron y no necesita responder a peticiones HTTP, por lo que tampoco requiere Cloudflare Access.

## Despliegue

### Requisitos

- Cuenta de Cloudflare (el plan gratuito es suficiente).
- **Node.js 22 o superior** (incluye `npm` y `npx`). Wrangler da soporte a las versiones Current, Active y Maintenance de Node.js, y las versiones recientes exigen al menos Node.js 22 porque Node.js 20 llegó al final de su vida útil. Comprueba tu versión con `node -v`.
- Este repositorio creado en GitHub con al menos un commit.


### Configuración de Node.js

1. Instala Node.js desde [nodejs.org](https://nodejs.org/) (se recomienda una versión LTS) o usa un gestor de versiones como `nvm` o `fnm`.
2. Comprueba la instalación:
   ```bash
   node -v
   npm -v
   ```
3. Opcional pero recomendable: fija la versión de Node.js del proyecto para que todos (y cualquier CI) usen la misma. Crea un archivo `.nvmrc` con el contenido `22` y añade esto a `package.json`:
   ```json
   "engines": { "node": ">=22" }
   ```
4. Instala las dependencias del proyecto (la plantilla añade Wrangler como dependencia de desarrollo):
   ```bash
   npm install
   ```
5. Scripts útiles en `package.json`:
   ```json
   "scripts": {
     "dev": "wrangler dev --test-scheduled",
     "deploy": "wrangler deploy"
   }
   ```
   Después ejecuta `npm run dev` o `npm run deploy`.

El Worker en sí no se ejecuta en Node.js: corre en el runtime `workerd` de Cloudflare. Node.js solo hace falta en tu equipo para usar Wrangler (pruebas locales y despliegue).

Comprueba también que `.gitignore` incluya `node_modules/`, `.dev.vars` y `.wrangler/`, para no subir dependencias, secretos locales ni caché de compilación.

### Pasos

1. **Crear el token de GitHub:** *Settings → Developer settings → Personal access tokens → Fine-grained tokens*. Limítalo a este repositorio y concede *Contents: Read and write*. Define una fecha de caducidad y anótala.
2. **Crear el proyecto:**
   ```bash
   npm create cloudflare@latest -- laliga-status
   cd laliga-status
   ```
3. **Copiar el código** en `src/index.js` y la configuración en `wrangler.toml`.
4. **Autenticar y guardar el secreto:**
   ```bash
   npx wrangler login
   npx wrangler secret put GITHUB_TOKEN
   ```
5. **Probar en local (opcional):** crea un `.dev.vars` con `GITHUB_TOKEN=...` (ya incluido en `.gitignore`) y ejecuta:
   ```bash
   npx wrangler dev --test-scheduled
   curl "http://localhost:8787/__scheduled"
   ```
6. **Desplegar:**
   ```bash
   npx wrangler deploy
   ```
7. **Verificar:** en *Workers & Pages → laliga-status → Logs* aparecen las ejecuciones; en el repositorio deben aparecer `laliga_status.json` y `laliga_status.txt`.

## Consumir el estado

Una vez creados, los archivos están disponibles en:

```
https://raw.githubusercontent.com/<usuario>/<repo>/main/laliga_status.json
https://raw.githubusercontent.com/<usuario>/<repo>/main/laliga_status.txt
```

GitHub cachea estas URLs unos minutos, por lo que los cambios pueden tardar en verse.

## Límites del plan gratuito de Cloudflare

| Límite | Uso de este Worker |
|---|---|
| 100.000 peticiones/día (compartidas en la cuenta) | 1.440 ejecuciones/día |
| 50 subrequests por ejecución | Máximo 10 (6 descargas, 2 GET y hasta 2 PUT) |
| 10 ms de CPU por ejecución de cron | Debería bastar con listas de cientos de IPs |
| 5 Cron Triggers por cuenta | 1 |

Si aparecen errores por exceso de CPU, habría que pasar al plan de pago.

## Solución de problemas

| Síntoma | Causa probable |
|---|---|
| Error 401 o 403 de GitHub | Token caducado, mal copiado o sin permiso *Contents: Read and write*. |
| Error 404 en el PUT | `GH_OWNER`, `GH_REPO` o `GH_BRANCH` incorrectos. |
| No se crean archivos | Falla alguna fuente (el Worker aborta sin escribir). Revisa los logs. |
| El estado no cambia | Aún no se han acumulado `CONSECUTIVE_READS` lecturas consecutivas. Mira `pendingState` y `pendingCount`. |
| Errores de CPU (1102) | Las listas son demasiado grandes para el plan gratuito. |

## Mantenimiento

- Renueva el token de GitHub antes de que caduque y actualízalo con `npx wrangler secret put GITHUB_TOKEN`.
- Los rangos de IPs de Cloudflare están definidos en el código. Compáralos de vez en cuando con la lista oficial: https://www.cloudflare.com/ips/
- Si cambia el formato o la ubicación de los TXT de origen, actualiza el objeto `SOURCES` en `src/index.js`.

## Seguridad

- El token nunca se guarda en el código ni en el repositorio; vive como secreto de Cloudflare.
- El token está limitado a un único repositorio y a un único permiso.
- La URL pública `workers.dev` está desactivada.
