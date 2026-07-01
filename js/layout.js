// src/js/layout.js

export default class Layout {

    constructor(canvas) {

        this.canvas = canvas;

        this.paper = {
            portrait: {
                width: 794,
                height: 1123
            },
            landscape: {
                width: 1123,
                height: 794
            }
        };

        this.orientation = "portrait";

        this.margin = 40;

        this.zoom = 1;

        this.gridSize = 20;

        this.gridVisible = false;

        this.gridObjects = [];

        this.updateCanvas();
    }

    //--------------------------------
    // Paper
    //--------------------------------

    setOrientation(mode) {

        if (!["portrait", "landscape"].includes(mode))
            return;

        this.orientation = mode;

        this.updateCanvas();
    }

    updateCanvas() {

        const paper = this.paper[this.orientation];

        this.canvas.setWidth(paper.width);
        this.canvas.setHeight(paper.height);

        this.canvas.calcOffset();

        this.renderGrid();

        this.canvas.requestRenderAll();

    }

    //--------------------------------
    // Margin
    //--------------------------------

    setMargin(value) {

        this.margin = value;

    }

    getDrawableArea() {

        const paper = this.paper[this.orientation];

        return {

            x: this.margin,

            y: this.margin,

            width: paper.width - this.margin * 2,

            height: paper.height - this.margin * 2

        };

    }

    //--------------------------------
    // Zoom
    //--------------------------------

    setZoom(value) {

        value = Math.max(0.2, Math.min(5, value));

        this.zoom = value;

        this.canvas.setZoom(value);

        this.canvas.requestRenderAll();

    }

    zoomIn(step = 0.1) {

        this.setZoom(this.zoom + step);

    }

    zoomOut(step = 0.1) {

        this.setZoom(this.zoom - step);

    }

    resetZoom() {

        this.setZoom(1);

    }

    //--------------------------------
    // Pan
    //--------------------------------

    pan(dx, dy) {

        const vpt = this.canvas.viewportTransform;

        vpt[4] += dx;

        vpt[5] += dy;

        this.canvas.requestRenderAll();

    }

    resetView() {

        this.canvas.setViewportTransform([1,0,0,1,0,0]);

        this.zoom = 1;

        this.canvas.requestRenderAll();

    }

    //--------------------------------
    // Grid
    //--------------------------------

    showGrid() {

        this.gridVisible = true;

        this.renderGrid();

    }

    hideGrid() {

        this.gridVisible = false;

        this.renderGrid();

    }

    toggleGrid() {

        this.gridVisible = !this.gridVisible;

        this.renderGrid();

    }

    renderGrid() {

        this.gridObjects.forEach(obj => this.canvas.remove(obj));

        this.gridObjects = [];

        if (!this.gridVisible)
            return;

        const width = this.canvas.getWidth();

        const height = this.canvas.getHeight();

        for (let x = 0; x <= width; x += this.gridSize) {

            const line = new fabric.Line([x,0,x,height],{

                stroke:"#eeeeee",

                selectable:false,

                evented:false

            });

            this.gridObjects.push(line);

            this.canvas.add(line);

        }

        for (let y = 0; y <= height; y += this.gridSize) {

            const line = new fabric.Line([0,y,width,y],{

                stroke:"#eeeeee",

                selectable:false,

                evented:false

            });

            this.gridObjects.push(line);

            this.canvas.add(line);

        }

        this.gridObjects.forEach(o=>o.sendToBack());

    }

    //--------------------------------
    // Auto Center
    //--------------------------------

    centerObjects() {

        const objects = this.canvas.getObjects().filter(obj=>!this.gridObjects.includes(obj));

        if(objects.length===0)
            return;

        const group = new fabric.Group(objects);

        group.center();

        group.destroy();

        this.canvas.requestRenderAll();

    }

    //--------------------------------
    // Fit Route
    //--------------------------------

    fitToPage() {

        const objects=this.canvas.getObjects().filter(obj=>!this.gridObjects.includes(obj));

        if(objects.length===0)
            return;

        const group=new fabric.Group(objects);

        const bounds=group.getBoundingRect();

        const area=this.getDrawableArea();

        const scale=Math.min(

            area.width/bounds.width,

            area.height/bounds.height

        );

        objects.forEach(obj=>{

            obj.scaleX*=scale;

            obj.scaleY*=scale;

            obj.left*=scale;

            obj.top*=scale;

            obj.setCoords();

        });

        group.destroy();

        this.centerObjects();

        this.canvas.requestRenderAll();

    }

}