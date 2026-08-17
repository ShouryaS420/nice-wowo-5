import { Server } from "socket.io";
import { socketAuthMiddleware } from "../../middleware/socketAuth.js";

let ioInstance = null;

export function initSocket(httpServer) {
    const io = new Server(httpServer, {
        cors: {
            origin: "*",
            methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
        },
        transports: ["websocket", "polling"],
    });

    io.use(socketAuthMiddleware);

    io.on("connection", (socket) => {
        const user = socket.user;

        if (!user?.id || !user?.type) {
            socket.disconnect(true);
            return;
        }

        socket.join(`${user.type.toLowerCase()}:${user.id}`);

        socket.on("join:workOrder", (workOrderId) => {
            if (workOrderId) socket.join(`workOrder:${workOrderId}`);
        });

        socket.on("leave:workOrder", (workOrderId) => {
            if (workOrderId) socket.leave(`workOrder:${workOrderId}`);
        });

        socket.on("join:supervisorTask", (taskId) => {
            if (taskId) socket.join(`supervisorTask:${taskId}`);
        });

        socket.on("leave:supervisorTask", (taskId) => {
            if (taskId) socket.leave(`supervisorTask:${taskId}`);
        });

        socket.on("join:executionJob", (jobId) => {
            if (jobId) socket.join(`executionJob:${jobId}`);
        });

        socket.on("leave:executionJob", (jobId) => {
            if (jobId) socket.leave(`executionJob:${jobId}`);
        });

        socket.on("join:executionJobsAdmin", () => {
            socket.join("admin:execution-jobs");
        });

        socket.on("join-work-order", (payload = {}) => {
            const workOrderId =
                payload.workOrderId ||
                payload.orderId ||
                payload.id ||
                null;

            if (!workOrderId) {
                socket.emit("workOrder:join-error", {
                    success: false,
                    message: "workOrderId is required.",
                });
                return;
            }

            const roomName = `workOrder:${workOrderId}`;

            socket.join(roomName);

            socket.emit("workOrder:joined", {
                success: true,
                workOrderId,
                roomName,
            });

            console.log("[socket] joined work order room", {
                socketId: socket.id,
                workOrderId,
                roomName,
            });
        });

        socket.on("leave-work-order", (payload = {}) => {
            const workOrderId =
                payload.workOrderId ||
                payload.orderId ||
                payload.id ||
                null;

            if (!workOrderId) return;

            const roomName = `workOrder:${workOrderId}`;

            socket.leave(roomName);

            console.log("[socket] left work order room", {
                socketId: socket.id,
                workOrderId,
                roomName,
            });
        });

        socket.on("disconnect", () => { });
    });

    ioInstance = io;
    return io;
}

export function getIO() {
    if (!ioInstance) {
        throw new Error("Socket.IO is not initialized");
    }

    return ioInstance;
}