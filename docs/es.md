# DD-WRT

Siga su router o punto de acceso [DD-WRT](https://dd-wrt.com) desde Gladys,
en su red local: quién está en casa (los teléfonos conectados al Wi-Fi), la
señal Wi-Fi y la dirección IP de cada dispositivo seguido, el estado y el
caudal del enlace a internet, el tiempo de funcionamiento y la carga del
router. Sin nube, sin cuenta.

La integración lee las páginas de estado de la interfaz web de DD-WRT
(`Status_Lan.live.asp`, `Status_Wireless.live.asp`,
`Status_Internet.live.asp`), las mismas que su navegador actualiza en
**Estado**, con el usuario del router. **Nunca cambia nada** en el router.

> **Desarrollada sin el hardware: sus comentarios son bienvenidos.** La
> integración está construida y probada con páginas escritas como las escribe
> el servidor web de DD-WRT (leído en su código fuente), no con un router
> real. Díganos qué funciona y qué no en las
> [issues](https://github.com/guim31/gladys-ddwrt/issues).

Este proyecto no está afiliado al proyecto DD-WRT. DD-WRT es una marca de su
titular.

## Lo que necesita

- Gladys Assistant **5.1.0** o posterior.
- Un router o punto de acceso con **DD-WRT** (una versión de los últimos diez
  años), accesible desde Gladys.
- El usuario de su interfaz web (`root` por defecto, con la contraseña elegida
  en el primer arranque).

## Instalación

### La configuración

En Gladys, **Integraciones → DD-WRT → Configuración**:

- **Dirección del router**: la dirección IP o el nombre del router, p. ej.
  `192.168.1.1`, con `:puerto` si su interfaz web no usa el puerto
  predeterminado. Una dirección copiada del navegador (`https://192.168.1.1/`)
  también sirve.
- **Usar HTTPS**: cifra la contraseña en su red. Active primero HTTPS en el
  router, en **Administración → Gestión → Acceso web**.
- **Aceptar un certificado autofirmado**: DD-WRT sirve HTTPS con un
  certificado creado en el router. Márquelo solo para su propio router.
- **Nombre de usuario** y **Contraseña**: el usuario de la interfaz web.
- **Intervalo de actualización**: de 10 s a 1 min (30 s por defecto). Los
  caudales son promedios sobre este intervalo.
- **Interfaz WAN**: la interfaz cuyos contadores dan el caudal WAN. Déjela
  vacía: la integración la lee en la página **Estado → Ancho de banda**, donde
  el gráfico se llama, p. ej., `WAN (eth1)`. Si el caudal sigue vacío,
  introduzca el nombre mostrado (`eth1`, `vlan2`, `ppp0`…).
- **Retardo de salida (minutos)**: un dispositivo que ya no se ve solo cuenta
  como ausente tras este retardo (5 min por defecto): un teléfono en reposo
  deja el Wi-Fi unos minutos.
- **Contar la tabla ARP como presente** (desactivado por defecto): ve los
  dispositivos con cable, pero Linux puede guardar una entrada ARP mucho
  después de la salida. Úselo para dispositivos siempre conectados (NAS,
  televisor), no para teléfonos.
- **Contar una concesión DHCP como presente** (desactivado por defecto): una
  concesión dura hasta que caduca (un día por defecto), mucho después de la
  salida.
- **Idioma de los nombres**: el idioma de los nombres de dispositivos y
  funciones, fijados cuando se añade un dispositivo a Gladys (francés por
  defecto).

Después, **Probar la conexión**: el informe dice lo que muestra el router
(clientes Wi-Fi, entradas ARP, concesiones, WAN, caudal). Un fallo se muestra
en rojo con su motivo (dirección, contraseña, certificado).

### Añadir los dispositivos

La pestaña **Descubrir** lista el router y los dispositivos que ve (clientes
Wi-Fi, concesiones DHCP, tabla ARP), con su nombre de host DHCP. Añada el
router y cada dispositivo que quiera seguir.

## Los dispositivos

### El router

- **Tiempo de funcionamiento** (horas).
- **Carga del sistema (1 min)**: la carga media, en porcentaje de un núcleo.
- **Clientes Wi-Fi**: los dispositivos asociados a todos sus puntos de acceso.
- **Enlace WAN**: 1 mientras la WAN tiene dirección, 0 cuando la ha perdido
  (un router sin WAN, como punto de acceso, no tiene función WAN).
- **Descarga WAN** y **Subida WAN** (Mbit/s): cuando se conoce la interfaz
  WAN.

### Dispositivos seguidos

- **Presencia**: 1 mientras el router ve el dispositivo en su Wi-Fi (y, con
  las opciones, en su tabla ARP o sus concesiones), 0 una vez pasado el
  retardo de salida. Utilizable con las funciones de presencia de Gladys y las
  escenas.
- **Dirección IP**.
- **Señal Wi-Fi (dBm)**: para un dispositivo visto en Wi-Fi, de -120 (nada) a 0. Se envía cuando cambia 3 dBm o más.

Cuando el router no se puede leer, nadie pasa a ausente: la presencia se
queda como estaba hasta que el router vuelva a responder.

## Panel

- **Router DD-WRT**: la carga, el caudal WAN, los clientes Wi-Fi, el enlace
  WAN y el tiempo de funcionamiento. El ajuste **Ocultar** quita los bloques
  que no necesite.
- **Dispositivos en casa**: los dispositivos seguidos con su nombre en Gladys,
  primero los presentes, luego los ausentes con el tiempo desde la última vez
  que se vieron. Ajuste: todos, o solo los presentes.

## Escenas

### Desencadenantes

- **Dispositivo seguido llegado**: un dispositivo seguido vuelve a verse.
  Elija el dispositivo, o déjelo vacío para cualquiera. Variables: nombre,
  dirección MAC, dirección IP.
- **Dispositivo seguido salido**: un dispositivo seguido está ausente (retardo
  de salida pasado). Mismo filtro de dispositivo. Variables: nombre, dirección
  MAC.
- **Dispositivo desconocido conectado**: una dirección MAC nunca vista se ha
  unido al Wi-Fi u obtenido una concesión DHCP. La primera lectura aprende la
  red tal como está, sin desencadenar. Filtro: visto por Wi-Fi o concesión
  DHCP. Variables: dirección MAC, dirección IP, nombre de host, interfaz Wi-Fi.
- **Enlace WAN cortado**: la WAN ha perdido su dirección.
- **Enlace WAN restablecido**: la WAN vuelve a tener dirección, con la
  duración del corte en minutos.

### Ideas de escenas

- Enviar un mensaje cuando un dispositivo desconocido se une al Wi-Fi de
  invitados.
- Poner la calefacción en eco cuando sale el último teléfono, y en confort
  cuando llega el primero.
- Avisar de la duración de un corte de internet una vez terminado.

## Frecuencia de lectura del router

La integración lee tres páginas de estado (cuatro con el caudal WAN) al
intervalo elegido, como lo hace una página **Estado** abierta en el navegador
cada pocos segundos. Gladys nunca consulta los dispositivos por sí misma.

## Solución de problemas

- **«nombre de usuario o contraseña rechazados por el router»**: compruebe el
  usuario de la interfaz web. Tras un rechazo, la integración espera
  5 minutos antes del siguiente intento (cada intento es un inicio de sesión
  fallido en el registro del router); **Probar la conexión** lo intenta en el
  acto.
- **«certificado rechazado»**: marque **Aceptar un certificado autofirmado**,
  o use HTTP.
- **«no hay página de estado DD-WRT en esta dirección»**: la dirección apunta
  a otro dispositivo o firmware.
- **Sin caudal WAN**: introduzca la **Interfaz WAN** mostrada en **Estado →
  Ancho de banda**.
- **Ningún cliente Wi-Fi listado**: desmarque **Enmascarar direcciones MAC** si
  su versión lo tiene (Administración → Gestión): una dirección enmascarada no
  se puede seguir.

## Límites

- Solo lectura: ni reinicio, ni interruptor Wi-Fi, ni bloqueo.
- Un router por integración. Varios puntos de acceso DD-WRT: siga el router
  principal (sus concesiones nombran todos los dispositivos), o aquel al que
  se conectan los teléfonos.
- La presencia Wi-Fi sigue la dirección MAC del dispositivo: un teléfono que
  usa una dirección privada (aleatoria) por red conserva la misma en su Wi-Fi,
  pero un restablecimiento la cambia.
- Las páginas de estado de DD-WRT no son una API oficial: su formato ha
  cambiado entre versiones. La integración lee el formato largo de las
  versiones recientes y el corto de las antiguas; avísenos si el suyo es
  distinto.
- Tomato y otros firmwares no son compatibles.
- Si la página Wi-Fi de un router que la tenía deja de responder, la
  presencia espera (nadie pasa a ausente) hasta que vuelva a responder.
