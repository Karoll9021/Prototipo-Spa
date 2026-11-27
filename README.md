# EKO+ Spa

Aplicación React + Vite conectada a una API Express/TypeScript y a la base MySQL existente `eko_plus`. Los datos del negocio se consultan y guardan en la API; el frontend no usa `localStorage` como persistencia.

## Requisitos

- Node.js y npm
- MySQL compatible con el esquema oficial de `eko_plus`
- Haber importado previamente el SQL oficial de Workbench

## Configuración

Desde la raíz del proyecto, copia y edita los archivos de ejemplo:

```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
```

Configura `VITE_API_URL` en `.env`. En `backend\.env`, establece las credenciales de MySQL (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`), los orígenes permitidos en `FRONTEND_ORIGIN` y un `JWT_SECRET` largo y aleatorio. Cambia también `ADMIN_EMAIL` y `ADMIN_PASSWORD` antes de crear la cuenta administrativa. No compartas ni subas los archivos `.env`.

Para este XAMPP, MariaDB responde en `::1:3306`; en esta máquina `127.0.0.1:3306` corresponde a otra instancia MySQL. Usa el host `::1` de la plantilla o cámbialo si tu instalación tiene otra configuración.

Instala dependencias en cada proyecto:

```powershell
npm install
Push-Location backend
npm install
Pop-Location
```

## Migración y cuenta inicial

La migración **altera las tablas existentes** de `eko_plus`; no crea tablas adicionales. Antes de ejecutarla, compara `backend\migrations\001_extend_eko_plus.sql` con el esquema importado y realiza un respaldo de la base. No la ejecutes sobre una base de producción sin validar el DDL y preparar recuperación.

```powershell
Push-Location backend
npm run migrate
npm run seed:admin
Pop-Location
```

La migración añade campos requeridos por la aplicación, incluyendo las especialidades de la empleada como JSON en `usuario`. Las devoluciones se guardan como JSON en `pago`; no se crea una tabla `devolucion`. El ejecutor registra el estado local en `backend\.migration-state.json`; conserva ese archivo y no lo borres para volver a ejecutar migraciones ya aplicadas.

## Ejecutar

Inicia el backend en una terminal:

```powershell
Push-Location backend
npm run dev
```

La API escucha en `http://localhost:3001` por defecto. En otra terminal, inicia el frontend desde la raíz:

```powershell
npm run dev
```

El frontend usa el puerto `8443` por defecto (puede cambiarse con `PORT`); el backend permite `http://localhost:5173` y `http://localhost:8443` por defecto. Ajusta `FRONTEND_ORIGIN` si usas otro origen. Para compilar en producción ejecuta `npm run build` en la raíz y `npm run build` dentro de `backend`.

## Alcance actual

Hay rutas CRUD para las entidades físicas del prototipo y rutas específicas para las devoluciones JSON, las reservas transaccionales y la configuración. Las sesiones activas no tienen todavía endpoints de consulta/revocación. La conexión y la migración deben probarse en el entorno MySQL real antes de usar el sistema con datos de operación.
