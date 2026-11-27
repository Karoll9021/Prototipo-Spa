import "dotenv/config";

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Falta configurar la variable de entorno ${name}.`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 3001),
  frontendOrigins: (process.env.FRONTEND_ORIGIN ?? "http://localhost:5173,http://localhost:8443,http://127.0.0.1:5173,http://127.0.0.1:8443")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean),
  database: {
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3306),
    name: process.env.DB_NAME ?? "eko_plus",
    user: process.env.DB_USER ?? "root",
    password: process.env.DB_PASSWORD ?? "",
  },
  jwtSecret: required("JWT_SECRET"),
  cookieSecure: process.env.COOKIE_SECURE === "true",
};
