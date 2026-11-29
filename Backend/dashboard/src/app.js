import express from "express";
import cors from "cors";
import morgan from "morgan";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import dashboardRoutes from "./routes/dashboard.routes.js";
import config from "./config/config.js";


const app = express();

// Trust Render's reverse proxy so req.ip reflects the real client IP.
app.set("trust proxy", 1);

// Security headers — must be first
app.use(helmet());

app.use(cors(
    {
        // The frontend is deployed separately from this BFF.  Keep localhost
        // working for development while allowing the configured production URL.
        origin: ["http://localhost:5173", config.FRONTEND_URL],
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
        allowedHeaders: ["Content-Type", "Authorization"],
        credentials: true,
    }
));
app.use(morgan("dev"));
app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: true, limit: "16kb" }));

app.use("/api/dashboard", dashboardRoutes);

app.get("/", (req, res) => {
    res.send("Dashboard Service is running");
});


// Export the Express app directly for listening on HTTP
export default app;
