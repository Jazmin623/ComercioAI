const { betterAuth } = require("better-auth");
const { Pool } = require("pg");
const pool = new Pool({ 
  connectionString: process.env.DATABASE_URL || 'postgresql://neondb_owner:npg_DtrwmGAn85Ey@ep-withered-term-bdahqc1p-pooler.c-8.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require' 
});

const auth = betterAuth({
  database: pool,
  emailAndPassword: { enabled: true },
   secret: "1234567890abcdef1234567890abcdef", 
  baseURL: process.env.BETTER_AUTH_URL || "http://localhost:3000",
  trustedOrigins: [
     "http://localhost:8080",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
    "https://comercio-8g3t9fal6-jazmin20.vercel.app"
  ],
       advanced: {
    useSecureCookies: false,
    crossSubDomainCookies: {
      enabled: false
    }
  }
});    

module.exports = { auth };