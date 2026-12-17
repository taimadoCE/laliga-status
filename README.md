# ⚽ LaLiga Status – Cloudflare Worker

Worker de Cloudflare que monitoriza listas públicas de direcciones IP bloqueadas por operadores españoles y determina si existe un bloqueo generalizado de IP de Cloudflare.

## Origen de los bloqueos

Los bloqueos de IP que se aplican en redes de operadores españoles durante los partidos de LaLiga no los ejecuta LaLiga, sino los propios operadores, en cumplimiento de una resolución judicial.

**Sentencia nº 310/2024, de 18 de diciembre de 2024 (ROJ SJM B 309/2024)**, del Juzgado de lo Mercantil nº 6 de Barcelona, en el procedimiento promovido por LaLiga y Telefónica Audiovisual Digital (TAD).

1. **Mecanismo dinámico.** LaLiga y TAD pueden comunicar a los operadores nuevas direcciones IP que sustituyan a las identificadas inicialmente. Los operadores demandados las ejecutan durante los partidos.
2. **Operadores demandados.** Figuran Movistar, MásOrange (fusión de Orange y MásMóvil), Vodafone y DIGI. Que una marca figure en la sentencia no implica que aplique el bloqueo igual en todas sus redes ni en todo momento.
3. **Allanamiento.** Las demandadas se allanaron íntegramente a la demanda, por lo que el juzgado resolvió sin más trámites y no hubo debate técnico contradictorio. Los proveedores de infraestructura cuyas IP compartidas podían verse afectadas no fueron parte.
4. **Fundamento técnico.** La demanda sostuvo, con informes aportados por LaLiga y TAD, que el cifrado del nombre del servidor (ECH) reducía la eficacia de los bloqueos por dominio. Esos informes no fueron contradichos en el procedimiento originario.
5. **Objeto del bloqueo.** El bloqueo recae sobre direcciones IP, no sobre dominios.

### Por qué afecta a webs legítimas

Las redes CDN, como Cloudflare, sirven a miles de clientes desde las mismas direcciones IP, porque las IPv4 son limitadas. Cuando se bloquea una dirección compartida con una emisión no autorizada, los servicios legítimos que la usan pueden perder accesibilidad, total o parcial, desde las redes afectadas. Compartir una dirección IP no convierte a una web en una emisora de fútbol.

### Recursos y contexto posterior

- **Marzo de 2025.** El juzgado desestimó las nulidades de actuaciones planteadas por Cloudflare y RootedCON, sin apreciar perjuicio acreditado en ese incidente.
- **Amparo.** Según LaLiga, que cita a RootedCON, el Tribunal Constitucional inadmitió el recurso de amparo el 3 de diciembre de 2026 [24].
- **Mayo de 2026.** El Juzgado de lo Mercantil de Córdoba rechazó imponer multas a NordVPN por no aplicar las listas de LaLiga. Según NordVPN es una decisión preliminar y el procedimiento de fondo sigue abierto.
- **Precedente de 2023 (PowVideo).** Cuando varios operadores se opusieron al bloqueo por IP por riesgo de sobrebloqueo, el juzgado limitó el bloqueo de direcciones a servidores dedicados en exclusiva a la plataforma y usó el DNS para el resto.

### Transparencia

No existe un listado oficial y público de las IP bloqueadas en cada jornada. Tampoco hay un registro de quién decide cada inclusión ni un aviso a los servicios afectados. Cada operador lo implementa a su manera. Este proyecto solo refleja observaciones sobre listas públicas y no constituye un listado oficial de órdenes de bloqueo.

## Funcionamiento

El sistema publica el estado en este repositorio mediante dos archivos:

- `laliga_status.json`: estado completo con información de diagnóstico.
- `laliga_status.txt`: estado simplificado en texto plano (`blocked` / `unblocked`).

Además, mantiene sincronizadas las seis listas TXT originales utilizadas como fuentes de datos, que publica [hayahora.futbol](https://hayahora.futbol/#sobre-los-bloqueos):

| Operador observado | Listado |
|--|--|
| Al menos uno de los operadores observados | `blocked-any.txt` |
| Movistar | `blocked-movistar.txt` |
| DIGI | `blocked-digi.txt` |
| Vodafone | `blocked-vodafone.txt` |
| Orange | `blocked-orange.txt` |
| MásMóvil | `blocked-masmovil.txt` |

Estos datos reflejan mediciones realizadas desde conexiones domésticas. Dependen de la red, del momento y de las direcciones observadas, y pueden contener errores u omisiones.

## Índice

- [Cómo funciona](#cómo-funciona)
- [Formato de salida](#formato-de-salida)
- [Configuración](#configuración)
- [Estructura del repositorio](#estructura-del-repositorio)
- [Despliegue](#despliegue)
- [Consumo del estado](#consumo-del-estado)
- [Límites de Cloudflare](#límites-de-cloudflare)
- [Solución de problemas](#solución-de-problemas)
- [Mantenimiento](#mantenimiento)
- [Seguridad](#seguridad)
- [Licencia y agradecimientos](#licencia-y-agradecimientos)

## Cómo funciona

Un Cron Trigger ejecuta el Worker cada minuto.

### 1. Obtención de las fuentes

El Worker descarga en paralelo (con `Promise.all()`) seis archivos TXT:

| Etiqueta | Fuente |
|---|---|
| movistar | https://hayahora.futbol/estado/blocked-movistar.txt |
| digi | https://hayahora.futbol/estado/blocked-digi.txt |
| vodafone | https://hayahora.futbol/estado/blocked-vodafone.txt |
| orange | https://hayahora.futbol/estado/blocked-orange.txt |
| masmovil | https://hayahora.futbol/estado/blocked-masmovil.txt |
| any | https://hayahora.futbol/estado/blocked-any.txt |

Si alguna fuente devuelve un error HTTP, la ejecución se interrumpe antes de comenzar la sincronización con GitHub.

### 2. Procesamiento de direcciones IP

Cada archivo se procesa individualmente:

- Se ignoran las líneas vacías.
- Se ignoran los comentarios que comienzan por `#`.
- Se descartan las direcciones IP no válidas.
- Se eliminan los duplicados.
- Se admiten direcciones IPv4 e IPv6.

La validación usa conversión numérica con `BigInt`, lo que permite comparar rangos CIDR sin librerías externas.

### 3. Identificación de IP de Cloudflare

El Worker tiene definidos en el código los rangos IPv4 e IPv6 de Cloudflare. Las direcciones se comparan con ellos mediante máscaras CIDR, y solo las que pertenecen a Cloudflare se usan para calcular los indicadores de bloqueo.

Los rangos oficiales pueden consultarse en <https://www.cloudflare.com/ips/>.

### 4. Sincronización de las fuentes originales con GitHub

El Worker mantiene en el repositorio una copia actualizada de los seis TXT originales. Para cada fuente:

1. Descarga el archivo original.
2. Consulta el archivo correspondiente en GitHub.
3. Compara el contenido descargado con el existente.
4. Si el contenido es idéntico, no realiza ninguna escritura.
5. Si hay diferencias, actualiza el archivo mediante la GitHub Contents API.

Los archivos sincronizados son `blocked-movistar.txt`, `blocked-digi.txt`, `blocked-vodafone.txt`, `blocked-orange.txt`, `blocked-masmovil.txt` y `blocked-any.txt`.

Así el repositorio conserva una copia de las listas en cada actualización, sin commits innecesarios cuando no hay cambios. Los commits de sincronización usan el mensaje `update blocked-<operador>.txt`.

### 5. Cálculo del estado observado

Se calculan dos indicadores:

- **`cloudflareBlockedIps`**: número de IP de Cloudflare distintas presentes en cualquiera de las seis listas.
- **`widelyBlockedIps`**: número de IP de Cloudflare que aparecen a la vez en al menos `MIN_OPERATORS` operadores.

Solo se consideran cinco operadores: Movistar, DIGI, Vodafone, Orange y MásMóvil. El archivo `any` se usa para contabilizar IP, pero no participa en el cálculo de operadores.

| Condición | Estado observado |
|---|---|
| `widelyBlockedIps >= CLOUDFLARE_IP_THRESHOLD` | `blocked` |
| `widelyBlockedIps < CLOUDFLARE_IP_THRESHOLD` | `unblocked` |

### 6. Antirrebote (debounce)

Para evitar cambios de estado por fluctuaciones puntuales de las fuentes, el cambio se confirma mediante lecturas consecutivas. La variable `CONSECUTIVE_READS` determina cuántas ejecuciones seguidas deben detectar el nuevo estado antes de modificar el estado oficial.

Ejemplo con `CONSECUTIVE_READS = 3`:

| Ejecución | Estado observado | Estado oficial |
|---|---|---|
| 1 | blocked | unblocked |
| 2 | blocked | unblocked |
| 3 | blocked | blocked |

Si durante el proceso se vuelve a observar el estado oficial, el contador pendiente se reinicia. El estado pendiente y su contador se guardan en `laliga_status.json`, lo que mantiene el antirrebote entre ejecuciones.

### 7. Publicación de resultados

Una vez calculado el estado, el Worker consulta los archivos actuales `laliga_status.json` y `laliga_status.txt`. El JSON incluye los indicadores y los datos de diagnóstico; el TXT contiene solo el estado oficial.

Para evitar commits innecesarios:

- El JSON solo se actualiza cuando cambian sus datos relevantes. `feedLastUpdate` se excluye de la comparación.
- El TXT solo se actualiza cuando cambia el estado publicado.
- Si los datos no han cambiado, no se realiza ninguna escritura.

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
| `lastChangeAt` | Fecha y hora del último cambio oficial (ISO 8601). |
| `lastChangeEpoch` | Fecha del último cambio oficial en Unix Epoch (segundos). |
| `isBlocked` | `true` si el estado oficial es `blocked`. |
| `state` | Estado oficial publicado. |
| `observedState` | Estado detectado en la ejecución actual, antes del antirrebote. |
| `cloudflareBlockedIps` | IP distintas de Cloudflare encontradas en las fuentes. |
| `widelyBlockedIps` | IP presentes en el número mínimo de operadores configurado. |
| `feedLastUpdate` | Fecha de actualización más reciente de las fuentes (usa `Last-Modified` si está disponible). |
| `pendingState` | Estado pendiente de confirmación, o `null`. |
| `pendingCount` | Lecturas consecutivas acumuladas para confirmar el estado pendiente. |

Si ninguna fuente proporciona una cabecera `Last-Modified` válida, se usa la hora de ejecución como referencia.

### `laliga_status.txt`

Contiene una única línea:

```text
blocked
```

o bien:

```text
unblocked
```

Representa siempre el estado oficial, después de aplicar el antirrebote.

## Configuración

La configuración del Worker está en `Cloudflare/wrangler.toml`.

### Variables de entorno

| Variable | Valor configurado | Descripción |
|---|---|---|
| `GH_OWNER` | Tu usuario de GitHub | Propietario del repositorio. |
| `GH_REPO` | `laliga-status` | Nombre del repositorio. |
| `GH_BRANCH` | Opcional | Rama donde se publican los archivos. Si no se indica, se usa la predeterminada. |
| `CLOUDFLARE_IP_THRESHOLD` | `5` | Número mínimo de IP ampliamente bloqueadas para considerar el estado `blocked`. |
| `MIN_OPERATORS` | `2` | Número mínimo de operadores en los que debe aparecer una IP. |
| `CONSECUTIVE_READS` | `3` | Lecturas consecutivas necesarias para confirmar un cambio de estado. |

### Secreto de GitHub

| Secreto | Descripción |
|---|---|
| `GITHUB_TOKEN` | Fine-grained Personal Access Token con permiso **Contents: Read and write** sobre el repositorio. |

El token debe configurarse como secreto de Cloudflare y nunca incluirse en `wrangler.toml` ni en el código fuente.

### `wrangler.toml`

```toml
name = "laliga-status"
main = "src/index.js"
compatibility_date = "2026-12-01"
workers_dev = false

[triggers]
crons = ["* * * * *"]

[vars]
GH_OWNER = "tu-usuario"
GH_REPO = "tu-repositorio"
# GH_BRANCH = "main"
CLOUDFLARE_IP_THRESHOLD = "5"
MIN_OPERATORS = "2"
CONSECUTIVE_READS = "3"
```

> **Importante:** sustituye `GH_OWNER` y `GH_REPO` por los datos reales de tu repositorio antes de desplegar.

`workers_dev = false` desactiva la URL pública `workers.dev`. El Worker funciona mediante ejecuciones programadas y no expone ningún endpoint HTTP.

Los valores alternativos definidos en el código (10 para el umbral y 3 para los operadores mínimos) solo se usan cuando no se proporcionan las variables de entorno correspondientes.

## Estructura del repositorio

```text
laliga-status/
│
├── Cloudflare/
│   ├── src/
│   │   └── index.js
│   └── wrangler.toml
│
├── blocked-any.txt
├── blocked-digi.txt
├── blocked-masmovil.txt
├── blocked-movistar.txt
├── blocked-orange.txt
├── blocked-vodafone.txt
│
├── laliga_status.json
├── laliga_status.txt
│
├── README.md
└── agradecimientos.md
```

Los archivos `blocked-*.txt` son copias sincronizadas de las fuentes originales.

## Despliegue

### Requisitos

- Cuenta de Cloudflare.
- Node.js 22 o superior.
- npm y npx.
- Repositorio de GitHub con al menos un commit.
- Fine-grained Personal Access Token de GitHub con permiso de escritura sobre los contenidos del repositorio.

### 1. Preparar el entorno

```bash
git clone https://github.com/taimadoCE/laliga-status.git
cd laliga-status/Cloudflare
npm install   # si corresponde
```

### 2. Configurar `wrangler.toml`

```toml
GH_OWNER = "taimadoCE"
GH_REPO = "laliga-status"
```

Si quieres usar una rama concreta, descomenta y configura `GH_BRANCH`.

### 3. Autenticar Cloudflare

```bash
npx wrangler login
```

### 4. Configurar el token de GitHub

```bash
npx wrangler secret put GITHUB_TOKEN
```

Introduce el token cuando Wrangler lo solicite.

### 5. Prueba local (opcional)

Crea un archivo `.dev.vars`:

```env
GITHUB_TOKEN=tu_token_de_github
```

Ejecuta el Worker:

```bash
npx wrangler dev --test-scheduled
```

Para probar la ejecución programada:

```bash
curl http://localhost:8787/__scheduled
```

### 6. Desplegar

Desde el directorio `Cloudflare/`:

```bash
npx wrangler deploy
```

### 7. Verificar el funcionamiento

- En Cloudflare: **Workers & Pages → laliga-status → Logs**.
- En GitHub, comprueba que se actualizan los seis `blocked-*.txt`, `laliga_status.json` y `laliga_status.txt`.

## Consumo del estado

Los archivos publicados pueden consultarse con GitHub Raw:

- JSON: https://raw.githubusercontent.com/taimadoCE/laliga-status/main/laliga_status.json
- TXT: https://raw.githubusercontent.com/taimadoCE/laliga-status/main/laliga_status.txt

Las fuentes sincronizadas también están disponibles una a una:

```text
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-movistar.txt
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-digi.txt
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-vodafone.txt
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-orange.txt
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-masmovil.txt
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-any.txt
```

GitHub puede aplicar caché a estas URL, por lo que los cambios pueden tardar unos minutos en estar disponibles.

## Límites de Cloudflare

El Worker está pensado para funcionar dentro de los límites del plan gratuito, aunque el consumo real depende de los cambios detectados y del tamaño de las fuentes.

| Límite | Uso estimado |
|---|---|
| 100.000 peticiones/día | 1.440 ejecuciones diarias del Cron. |
| 50 subrequests por ejecución | Hasta 22 llamadas externas en el peor caso teórico. |
| 10 ms de CPU por ejecución de cron | Depende del volumen de IP procesadas. |
| 5 Cron Triggers por cuenta | 1 utilizado. |

El cálculo de hasta 22 subrequests contempla:

- 6 descargas de fuentes.
- Hasta 6 GET para comprobar los TXT sincronizados.
- Hasta 6 PUT para actualizar esos TXT.
- 2 GET para recuperar los archivos de estado.
- Hasta 2 PUT para publicar los resultados.

La sincronización evita escrituras innecesarias cuando los archivos no cambian. Los límites de CPU y subrequests deben verificarse en los registros de Cloudflare, sobre todo si el tamaño de las listas crece mucho.

## Solución de problemas

| Síntoma | Causa probable |
|---|---|
| Error 401 o 403 de GitHub | Token caducado, incorrecto o sin permisos suficientes. |
| Error 404 en GitHub | `GH_OWNER`, `GH_REPO` o `GH_BRANCH` incorrectos. |
| No se sincronizan los TXT | Error en alguna fuente o en la API de GitHub. |
| No se actualiza el estado | Error durante la ejecución o ausencia de cambios relevantes. |
| El estado no cambia | Todavía no se han acumulado las lecturas consecutivas necesarias. |
| `pendingCount` no aumenta | La lectura actual ha vuelto al estado oficial o se ha detectado otro estado pendiente. |
| Errores de CPU (1102) | El volumen de datos supera el presupuesto de CPU disponible. |

Para investigar un cambio de estado, consulta `pendingState` y `pendingCount` en `laliga_status.json`.

## Mantenimiento

- Renovar el token de GitHub antes de que caduque.
- Actualizar el secreto cuando sea necesario:
  ```bash
  npx wrangler secret put GITHUB_TOKEN
  ```
- Comprobar periódicamente los rangos IPv4 e IPv6 de Cloudflare: <https://www.cloudflare.com/ips/>.
- Si cambia la ubicación o el formato de las fuentes, actualizar el objeto `SOURCES` de `Cloudflare/src/index.js`.
- Revisar los registros de ejecución del Worker.
- Comprobar que las copias `blocked-*.txt` siguen sincronizadas.

## Seguridad

- El token de GitHub se almacena como secreto de Cloudflare.
- El token debe tener permisos limitados al repositorio correspondiente.
- No se almacenan credenciales en el código fuente.
- La URL pública `workers.dev` está desactivada.
- El Worker no expone endpoints HTTP públicos.

## Licencia y agradecimientos

Consulta [agradecimientos.md](agradecimientos.md) para conocer las fuentes y contribuciones utilizadas en el proyecto.
