# Panel de Oficina

Panel de inicio para Windows con correos, citas, tareas y clientes. Se actualiza solo.

- Probar: `npm ci`, `npm test`, `npm start`
- Publicar: sube el número de `version` en `package.json` y súbelo a `main`. GitHub crea el instalador, lo prueba en Windows y lo publica en Releases.

## Seguridad

- Contraseñas cifradas por Windows, solo en el ordenador donde se escriben. Conviene una contraseña de aplicación de Google por ordenador: si se pierde uno, se anula la suya.
- La ventana no tiene acceso a internet ni al sistema, y el programa no arranca si alguien cambia sus archivos.
- Quien pueda publicar en este repositorio puede actualizar todos los ordenadores: protege la cuenta de GitHub con la verificación en dos pasos.
- Cada subida y cada lunes, GitHub revisa el código (CodeQL) y las dependencias (`npm audit`).
