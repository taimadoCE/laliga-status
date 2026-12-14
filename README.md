⚽ LaLiga Status – Cloudflare Worker

Worker de Cloudflare que monitoriza listas públicas de direcciones IP bloqueadas por operadores españoles y determina si existe un bloqueo generalizado de direcciones IP pertenecientes a Cloudflare.

El sistema publica automáticamente el estado en este repositorio mediante dos archivos:

laliga_status.json: estado completo con información de diagnóstico.
laliga_status.txt: estado simplificado en texto plano (blocked / unblocked).

Además, mantiene sincronizadas las seis listas TXT originales utilizadas como fuentes de datos.

Cómo funciona

Un Cron Trigger ejecuta el Worker cada minuto.

1. Obtención de las fuentes

El Worker descarga en paralelo seis archivos TXT:

Etiqueta	Fuente
movistar	https://hayahora.futbol/estado/blocked-movistar.txt
digi	https://hayahora.futbol/estado/blocked-digi.txt
vodafone	https://hayahora.futbol/estado/blocked-vodafone.txt
orange	https://hayahora.futbol/estado/blocked-orange.txt
masmovil	https://hayahora.futbol/estado/blocked-masmovil.txt
any	https://hayahora.futbol/estado/blocked-any.txt

Las descargas se realizan en paralelo mediante Promise.all().

Si alguna fuente devuelve un error HTTP, la ejecución se interrumpe antes de comenzar la sincronización con GitHub.

2. Procesamiento de direcciones IP

Cada archivo se procesa individualmente:

Se ignoran líneas vacías.
Se ignoran comentarios que comiencen por #.
Se descartan las direcciones IP no válidas.
Se eliminan duplicados.
Se admiten direcciones IPv4 e IPv6.

La validación de direcciones utiliza conversión numérica mediante BigInt, permitiendo realizar comparaciones de rangos CIDR sin depender de librerías externas.

3. Identificación de direcciones IP de Cloudflare

El Worker dispone de rangos IPv4 e IPv6 de Cloudflare definidos directamente en el código.

Las direcciones se comparan contra dichos rangos mediante máscaras CIDR.

Únicamente las direcciones pertenecientes a Cloudflare se utilizan para calcular los indicadores de bloqueo.

Los rangos utilizados se pueden consultar en:

https://www.cloudflare.com/ips/

4. Sincronización de las fuentes originales con GitHub

Una de las funcionalidades del Worker es mantener una copia actualizada de los seis TXT originales dentro del repositorio.

Para cada fuente:

Descarga el archivo original.
Consulta el archivo correspondiente en GitHub.
Compara el contenido descargado con el existente.
Si el contenido es idéntico, no realiza ninguna operación de escritura.
Si detecta diferencias, actualiza el archivo mediante GitHub Contents API.

Los archivos sincronizados son:

blocked-movistar.txt
blocked-digi.txt
blocked-vodafone.txt
blocked-orange.txt
blocked-masmovil.txt
blocked-any.txt

De esta forma, el repositorio conserva una copia de las listas utilizadas en cada actualización, sin generar commits innecesarios cuando no hay cambios.

Los commits de sincronización utilizan el mensaje update blocked-<operador>.txt.

5. Cálculo del estado observado

Se calculan dos indicadores:

cloudflareBlockedIps

Número de direcciones IP de Cloudflare distintas presentes en cualquiera de las seis listas.

widelyBlockedIps

Número de direcciones IP de Cloudflare que aparecen simultáneamente en al menos MIN_OPERATORS operadores.

Solo se consideran los cinco operadores:

Movistar
DIGI
Vodafone
Orange
MásMóvil

El archivo any se utiliza para contabilizar direcciones IP, pero no participa en el cálculo de operadores.

El estado observado se determina mediante:

Condición	Estado observado
widelyBlockedIps >= CLOUDFLARE_IP_THRESHOLD	blocked
widelyBlockedIps < CLOUDFLARE_IP_THRESHOLD	unblocked
6. Antirrebote (debounce)

Para evitar cambios de estado provocados por fluctuaciones puntuales de las fuentes, se implementa un mecanismo de confirmación mediante lecturas consecutivas.

La variable CONSECUTIVE_READS determina cuántas ejecuciones consecutivas deben detectar el nuevo estado antes de modificar el estado oficial.

Ejemplo con CONSECUTIVE_READS = 3:

Ejecución	Estado observado	Estado oficial
1	blocked	unblocked
2	blocked	unblocked
3	blocked	blocked

Si durante el proceso vuelve a observarse el estado oficial, el contador pendiente se reinicia.

El estado pendiente y su contador se almacenan en laliga_status.json, permitiendo mantener el antirrebote entre ejecuciones del Worker.

7. Publicación de resultados

Una vez calculado el estado, el Worker consulta los archivos actuales del repositorio:

laliga_status.json
laliga_status.txt

El JSON se genera con los indicadores y datos de diagnóstico.

El TXT contiene exclusivamente el estado oficial.

Para evitar commits innecesarios:

El JSON solamente se actualiza cuando cambian sus datos relevantes.
feedLastUpdate se excluye de la comparación.
El TXT solamente se actualiza cuando cambia el estado publicado.

Si los datos no han cambiado, no se realiza ninguna escritura.

Formato de salida
laliga_status.json

Ejemplo de estructura:

json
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

Campo	Descripción
lastChangeAt	Fecha y hora del último cambio oficial (ISO 8601).
lastChangeEpoch	Fecha del último cambio oficial en Unix Epoch (segundos).
isBlocked	true si el estado oficial es blocked.
state	Estado oficial publicado.
observedState	Estado detectado en la ejecución actual, antes del antirrebote.
cloudflareBlockedIps	Direcciones IP distintas de Cloudflare encontradas en las fuentes.
widelyBlockedIps	Direcciones IP presentes en el número mínimo de operadores configurado.
feedLastUpdate	Fecha de actualización más reciente de las fuentes, utilizando Last-Modified cuando está disponible.
pendingState	Estado pendiente de confirmación o null.
pendingCount	Número de lecturas consecutivas acumuladas para confirmar el estado pendiente.

Si ninguna fuente proporciona una cabecera Last-Modified válida, se utiliza la hora de ejecución como referencia.

laliga_status.txt

Contiene una única línea:

text
blocked


O bien:

text
unblocked


Representa siempre el estado oficial, después de aplicar el antirrebote.

Configuración

La configuración del Worker se encuentra en:

Cloudflare/wrangler.toml

Variables de entorno
Variable	Valor configurado	Descripción
GH_OWNER	Tu usuario de GitHub	Propietario del repositorio.
GH_REPO	laliga-status	Nombre del repositorio.
GH_BRANCH	Opcional	Rama donde se publicarán los archivos. Si no se especifica, GitHub utiliza la rama predeterminada.
CLOUDFLARE_IP_THRESHOLD	5	Número mínimo de IPs ampliamente bloqueadas para considerar el estado blocked.
MIN_OPERATORS	2	Número mínimo de operadores en los que debe aparecer una IP.
CONSECUTIVE_READS	3	Lecturas consecutivas necesarias para confirmar un cambio de estado.
Secreto de GitHub

El Worker necesita un token de GitHub para consultar y actualizar los archivos del repositorio.

Secreto	Descripción
GITHUB_TOKEN	Fine-grained Personal Access Token con permiso Contents: Read and write sobre el repositorio.

El token debe configurarse como secreto de Cloudflare y nunca incluirse en wrangler.toml ni en el código fuente.

Configuración actual de wrangler.toml
toml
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


Importante: sustituye GH_OWNER y GH_REPO por los datos reales de tu repositorio antes de desplegar.

workers_dev = false desactiva la URL pública workers.dev. El Worker funciona mediante ejecuciones programadas y no necesita exponer un endpoint HTTP.

Los valores alternativos definidos en el código (10 para el umbral y 3 para los operadores mínimos) solamente se utilizan cuando no se proporcionan las correspondientes variables de entorno.

Estructura del repositorio
text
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


Los archivos blocked-*.txt son copias sincronizadas de las fuentes originales.

Despliegue
Requisitos
Cuenta de Cloudflare.
Node.js 22 o superior.
npm y npx.
Repositorio de GitHub con al menos un commit.
Fine-grained Personal Access Token de GitHub con permiso de escritura sobre los contenidos del repositorio.
1. Preparar el entorno

Clona el repositorio:

bash
git clone https://github.com/taimadoCE/laliga-status.git
cd laliga-status


Accede al directorio de Cloudflare:

bash
cd Cloudflare


Instala las dependencias del proyecto si corresponde:

bash
npm install

2. Configurar wrangler.toml

Edita el archivo wrangler.toml y establece:

toml
GH_OWNER = "taimadoCE"
GH_REPO = "laliga-status"


Si deseas utilizar una rama específica, descomenta y configura GH_BRANCH.

3. Autenticar Cloudflare
bash
npx wrangler login

4. Configurar el token de GitHub
bash
npx wrangler secret put GITHUB_TOKEN


Introduce el token cuando Wrangler lo solicite.

5. Prueba local (opcional)

Crea un archivo .dev.vars:

env
GITHUB_TOKEN=tu_token_de_github


Ejecuta el Worker:

bash
npx wrangler dev --test-scheduled


Para probar la ejecución programada:

bash
curl http://localhost:8787/__scheduled

6. Desplegar

Desde el directorio Cloudflare/:

bash
npx wrangler deploy

7. Verificar el funcionamiento

En Cloudflare:

Workers & Pages → laliga-status → Logs

En GitHub, comprueba que se actualizan:

Los seis archivos blocked-*.txt.
laliga_status.json.
laliga_status.txt.
Consumo del estado

Los archivos publicados pueden consultarse directamente mediante GitHub Raw:

JSON:

https://raw.githubusercontent.com/taimadoCE/laliga-status/main/laliga_status.json

TXT:

https://raw.githubusercontent.com/taimadoCE/laliga-status/main/laliga_status.txt

Las fuentes originales sincronizadas también están disponibles individualmente:

text
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-movistar.txt
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-digi.txt
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-vodafone.txt
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-orange.txt
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-masmovil.txt
https://raw.githubusercontent.com/taimadoCE/laliga-status/main/blocked-any.txt


GitHub puede aplicar caché a estas URL, por lo que los cambios pueden tardar unos minutos en estar disponibles.

Límites de Cloudflare

El Worker está diseñado para funcionar dentro de los límites del plan gratuito de Cloudflare, aunque el consumo real depende de los cambios detectados y del tamaño de las fuentes.

Límite	Uso estimado
100.000 peticiones/día	1.440 ejecuciones diarias del Cron.
50 subrequests por ejecución	Hasta 22 llamadas externas en el peor caso teórico.
10 ms de CPU por ejecución de cron	Depende del volumen de IPs procesadas.
5 Cron Triggers por cuenta	1 utilizado.

El cálculo de hasta 22 subrequests contempla:

6 descargas de fuentes.
Hasta 6 consultas GET para comprobar los TXT sincronizados.
Hasta 6 escrituras PUT para actualizar esos TXT.
2 consultas GET para recuperar los archivos de estado.
Hasta 2 escrituras PUT para publicar los resultados.

La sincronización evita escrituras innecesarias cuando los archivos no han cambiado.

Los límites de CPU y subrequests deben verificarse en los registros de Cloudflare, especialmente si aumenta considerablemente el tamaño de las listas.

Solución de problemas
Síntoma	Causa probable
Error 401 o 403 de GitHub	Token caducado, incorrecto o sin permisos suficientes.
Error 404 en GitHub	GH_OWNER, GH_REPO o GH_BRANCH incorrectos.
No se sincronizan los TXT	Error en alguna fuente o en la API de GitHub.
No se actualiza el estado	Error durante la ejecución o ausencia de cambios relevantes.
El estado no cambia	Todavía no se han acumulado las lecturas consecutivas necesarias.
pendingCount no aumenta	La lectura actual ha vuelto al estado oficial o se ha detectado otro estado pendiente.
Errores de CPU (1102)	El volumen de datos supera el presupuesto de CPU disponible.

Para investigar un cambio de estado, consulta pendingState y pendingCount en laliga_status.json.

Mantenimiento
Renovar el token de GitHub antes de su caducidad.
Actualizar el secreto cuando sea necesario:
bash
npx wrangler secret put GITHUB_TOKEN

Comprobar periódicamente los rangos IPv4 e IPv6 de Cloudflare:

https://www.cloudflare.com/ips/

Si cambia la ubicación o el formato de las fuentes, actualizar el objeto SOURCES de Cloudflare/src/index.js.
Revisar los registros de ejecución del Worker.
Comprobar periódicamente que las copias blocked-*.txt se mantienen sincronizadas.
Seguridad
El token de GitHub se almacena como secreto de Cloudflare.
El token debe tener permisos limitados al repositorio correspondiente.
No se almacenan credenciales en el código fuente.
La URL pública workers.dev está desactivada.
El Worker no expone endpoints HTTP públicos.
Licencia y agradecimientos

Consulta agradecimientos.md para conocer las fuentes y contribuciones utilizadas en el proyecto.
