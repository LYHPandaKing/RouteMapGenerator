/**
 * draw.js
 * RouteMapGenerator
 * Canvas Drawing Engine
 */

export default class DrawEngine {
    constructor(canvas, options = {}) {
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");

        this.options = {
            background: "#FFFFFF",
            routeWidth: 12,
            routeColor: "#E4002B",

            stationRadius: 8,
            stationFill: "#FFFFFF",
            stationStroke: "#000000",
            stationStrokeWidth: 2,

            font: "18px Arial",
            textColor: "#000000",

            ...options
        };
    }

    /**
     * Clear canvas
     */
    clear() {
        this.ctx.clearRect(
            0,
            0,
            this.canvas.width,
            this.canvas.height
        );
    }

    /**
     * Fill background
     */
    drawBackground(color = this.options.background) {
        this.ctx.save();

        this.ctx.fillStyle = color;

        this.ctx.fillRect(
            0,
            0,
            this.canvas.width,
            this.canvas.height
        );

        this.ctx.restore();
    }

    /**
     * Draw polyline
     */
    drawPolyline(points, color = this.options.routeColor) {
        if (!points || points.length < 2) return;

        const ctx = this.ctx;

        ctx.save();

        ctx.beginPath();

        ctx.moveTo(points[0].x, points[0].y);

        for (let i = 1; i < points.length; i++) {
            ctx.lineTo(points[i].x, points[i].y);
        }

        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.lineWidth = this.options.routeWidth;
        ctx.strokeStyle = color;

        ctx.stroke();

        ctx.restore();
    }

    /**
     * Alias
     */
    drawRoute(points, color) {
        this.drawPolyline(points, color);
    }

    /**
     * Draw grid (Debug)
     */
    drawGrid(step = 50, color = "#EEEEEE") {
        const ctx = this.ctx;

        ctx.save();

        ctx.strokeStyle = color;
        ctx.lineWidth = 1;

        for (let x = 0; x <= this.canvas.width; x += step) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, this.canvas.height);
            ctx.stroke();
        }

        for (let y = 0; y <= this.canvas.height; y += step) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(this.canvas.width, y);
            ctx.stroke();
        }

        ctx.restore();
    }

    /**
     * Draw point (Debug)
     */
    drawPoint(x, y, color = "#FF0000", radius = 3) {
        const ctx = this.ctx;

        ctx.save();

        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);

        ctx.fillStyle = color;
        ctx.fill();

        ctx.restore();
    }

    /**
     * Draw multiple debug points
     */
    drawPoints(points) {
        if (!points) return;

        points.forEach((p) => {
            this.drawPoint(p.x, p.y);
        });
    }
}

    /**
     * Draw station
     */
    drawStation(station) {
        const ctx = this.ctx;

        const radius = station.radius || this.options.stationRadius;
        const fill = station.fill || this.options.stationFill;
        const stroke = station.stroke || this.options.stationStroke;
        const strokeWidth =
            station.strokeWidth || this.options.stationStrokeWidth;

        ctx.save();

        ctx.beginPath();
        ctx.arc(
            station.x,
            station.y,
            radius,
            0,
            Math.PI * 2
        );

        ctx.fillStyle = fill;
        ctx.fill();

        ctx.lineWidth = strokeWidth;
        ctx.strokeStyle = stroke;
        ctx.stroke();

        ctx.restore();
    }

    /**
     * Draw terminal station
     */
    drawTerminal(station) {
        const ctx = this.ctx;

        const radius =
            (station.radius || this.options.stationRadius) + 4;

        ctx.save();

        ctx.beginPath();

        ctx.arc(
            station.x,
            station.y,
            radius,
            0,
            Math.PI * 2
        );

        ctx.fillStyle =
            station.color ||
            this.options.routeColor;

        ctx.fill();

        ctx.restore();
    }

    /**
     * Draw interchange station
     */
    drawInterchange(station) {

        const ctx = this.ctx;

        const outer =
            (station.radius || this.options.stationRadius) + 5;

        const inner =
            station.radius || this.options.stationRadius;

        ctx.save();

        ctx.beginPath();

        ctx.arc(
            station.x,
            station.y,
            outer,
            0,
            Math.PI * 2
        );

        ctx.fillStyle = "#FFFFFF";
        ctx.fill();

        ctx.lineWidth = 3;
        ctx.strokeStyle = "#000000";
        ctx.stroke();

        ctx.beginPath();

        ctx.arc(
            station.x,
            station.y,
            inner,
            0,
            Math.PI * 2
        );

        ctx.fillStyle = "#FFFFFF";
        ctx.fill();

        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.restore();
    }

    /**
     * Draw square station
     */
    drawSquare(station) {

        const ctx = this.ctx;

        const size =
            (station.radius || this.options.stationRadius) * 2;

        ctx.save();

        ctx.beginPath();

        ctx.rect(
            station.x - size / 2,
            station.y - size / 2,
            size,
            size
        );

        ctx.fillStyle =
            station.fill ||
            "#FFFFFF";

        ctx.fill();

        ctx.lineWidth = 2;
        ctx.strokeStyle = "#000000";
        ctx.stroke();

        ctx.restore();
    }

    /**
     * Draw station border only
     */
    drawStationBorder(station) {

        const ctx = this.ctx;

        const radius =
            station.radius || this.options.stationRadius;

        ctx.save();

        ctx.beginPath();

        ctx.arc(
            station.x,
            station.y,
            radius,
            0,
            Math.PI * 2
        );

        ctx.lineWidth = 4;
        ctx.strokeStyle =
            station.stroke ||
            "#000000";

        ctx.stroke();

        ctx.restore();
    }

    /**
     * Draw all stations
     */
    drawStations(stations = []) {

        stations.forEach((station) => {

            switch (station.type) {

                case "terminal":
                    this.drawTerminal(station);
                    break;

                case "interchange":
                    this.drawInterchange(station);
                    break;

                case "square":
                    this.drawSquare(station);
                    break;

                default:
                    this.drawStation(station);

            }

        });

    }
    
    /**
     * Draw station label
     */
    drawLabel(station) {
        const ctx = this.ctx;

        const offsetX = station.labelOffsetX ?? 18;
        const offsetY = station.labelOffsetY ?? 6;

        ctx.save();

        ctx.font = station.font || this.options.font;
        ctx.fillStyle = station.color || this.options.textColor;
        ctx.textAlign = station.align || "left";
        ctx.textBaseline = "middle";

        ctx.fillText(
            station.name || "",
            station.x + offsetX,
            station.y + offsetY
        );

        ctx.restore();
    }

    /**
     * Draw bilingual label
     */
    drawChineseEnglishLabel(station) {
        const ctx = this.ctx;

        const x = station.x + (station.labelOffsetX ?? 20);
        const y = station.y;

        ctx.save();

        ctx.textAlign = "left";
        ctx.textBaseline = "middle";

        if (station.nameZh) {
            ctx.font = "bold 18px Arial";
            ctx.fillStyle = this.options.textColor;

            ctx.fillText(
                station.nameZh,
                x,
                y - 10
            );
        }

        if (station.nameEn) {
            ctx.font = "14px Arial";
            ctx.fillStyle = "#555";

            ctx.fillText(
                station.nameEn,
                x,
                y + 12
            );
        }

        ctx.restore();
    }

    /**
     * Draw all labels
     */
    drawLabels(stations = []) {
        stations.forEach((station) => {

            if (station.nameZh || station.nameEn) {
                this.drawChineseEnglishLabel(station);
            } else {
                this.drawLabel(station);
            }

        });
    }

    /**
     * Draw direction arrow
     */
    drawArrow(start, end, size = 12) {

        const ctx = this.ctx;

        const angle = Math.atan2(
            end.y - start.y,
            end.x - start.x
        );

        ctx.save();

        ctx.translate(end.x, end.y);
        ctx.rotate(angle);

        ctx.beginPath();

        ctx.moveTo(0, 0);
        ctx.lineTo(-size, -size / 2);
        ctx.lineTo(-size, size / 2);

        ctx.closePath();

        ctx.fillStyle = this.options.routeColor;
        ctx.fill();

        ctx.restore();
    }

    /**
     * Draw image
     */
    drawImage(image, x, y, width, height) {

        if (!image) return;

        this.ctx.drawImage(
            image,
            x,
            y,
            width,
            height
        );
    }

    /**
     * Draw SVG/Icon
     */
    drawIcon(icon) {

        if (!icon || !icon.image) return;

        this.drawImage(
            icon.image,
            icon.x,
            icon.y,
            icon.width || 24,
            icon.height || 24
        );
    }

    /**
     * Draw multiple icons
     */
    drawIcons(icons = []) {

        icons.forEach(icon => {
            this.drawIcon(icon);
        });

    }

    /**
     * Draw route direction
     */
    drawRouteDirection(points = []) {

        if (points.length < 2) return;

        this.drawArrow(
            points[points.length - 2],
            points[points.length - 1]
        );

    }
    
    /**
     * Draw quadratic bezier curve
     */
    drawBezier(points, color = this.options.routeColor) {

        if (!points || points.length < 3) {
            return this.drawPolyline(points, color);
        }

        const ctx = this.ctx;

        ctx.save();

        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);

        for (let i = 1; i < points.length - 1; i++) {

            const xc = (points[i].x + points[i + 1].x) / 2;
            const yc = (points[i].y + points[i + 1].y) / 2;

            ctx.quadraticCurveTo(
                points[i].x,
                points[i].y,
                xc,
                yc
            );

        }

        ctx.lineTo(
            points[points.length - 1].x,
            points[points.length - 1].y
        );

        ctx.strokeStyle = color;
        ctx.lineWidth = this.options.routeWidth;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";

        ctx.stroke();

        ctx.restore();
    }

    /**
     * Resize canvas
     */
    resize(width, height) {

        this.canvas.width = width;
        this.canvas.height = height;

    }

    /**
     * Update drawing options
     */
    setOptions(options = {}) {

        this.options = {
            ...this.options,
            ...options
        };

    }

    /**
     * Main render function
     */
    render(data = {}) {

        this.clear();

        this.drawBackground();

        if (data.grid) {
            this.drawGrid();
        }

        if (data.route) {

            if (data.route.smooth) {
                this.drawBezier(
                    data.route.points,
                    data.route.color
                );
            } else {
                this.drawRoute(
                    data.route.points,
                    data.route.color
                );
            }

            if (data.route.direction) {
                this.drawRouteDirection(
                    data.route.points
                );
            }

        }

        if (data.stations) {
            this.drawStations(data.stations);
            this.drawLabels(data.stations);
        }

        if (data.icons) {
            this.drawIcons(data.icons);
        }

    }

    /**
     * Export canvas as PNG
     */
    toPNG() {

        return this.canvas.toDataURL("image/png");

    }

    /**
     * Download PNG
     */
    downloadPNG(filename = "RouteMap.png") {

        const link = document.createElement("a");

        link.download = filename;
        link.href = this.toPNG();

        link.click();

    }

    /**
     * Return CanvasRenderingContext2D
     */
    getContext() {

        return this.ctx;

    }

    /**
     * Return canvas
     */
    getCanvas() {

        return this.canvas;

    }
}   