/* ======================================================
   KMB Route Map Generator v2
   app.js
====================================================== */

/* ======================================================
   Global Variables
====================================================== */

const APP = {

    layoutMode: "single",

    routeNo: "",

    outbound: null,

    inbound: null,

    currentStops: [],

    returnStops: [],

    loopIndex: -1,

    canvas: null,

    ctx: null

};

/* ======================================================
   DOM Ready
====================================================== */

window.addEventListener("DOMContentLoaded", () => {

    initCanvas();

    initUI();

    bindEvents();

});

/* ======================================================
   Canvas
====================================================== */

function initCanvas(){

    APP.canvas = document.getElementById("routeCanvas");

    APP.ctx = APP.canvas.getContext("2d");

    APP.canvas.width = 794;

    APP.canvas.height = 1123;

    clearCanvas();

}

/* ======================================================
   Clear Canvas
====================================================== */

function clearCanvas(){

    APP.ctx.fillStyle = "#ffffff";

    APP.ctx.fillRect(

        0,

        0,

        APP.canvas.width,

        APP.canvas.height

    );

}

/* ======================================================
   UI
====================================================== */

function initUI(){

    document.getElementById("returnCard").style.display="none";

    document.getElementById("circularCard").style.display="none";

}

/* ======================================================
   Event Binding
====================================================== */

function bindEvents(){

    document

    .getElementById("layoutMode")

    .addEventListener(

        "change",

        layoutChanged

    );

    document

    .getElementById("searchBtn")

    .addEventListener(

        "click",

        () => {

            if(typeof searchRoute==="function"){

                searchRoute();

            }

        }

    );

    document

    .getElementById("generateBtn")

    .addEventListener(

        "click",

        generatePreview

    );

    document

    .getElementById("downloadBtn")

    .addEventListener(

        "click",

        () => {

            if(typeof downloadPNG==="function"){

                downloadPNG();

            }

        }

    );

}

/* ======================================================
   Layout Changed
====================================================== */

function layoutChanged(){

    APP.layoutMode =

    document

    .getElementById("layoutMode")

    .value;

    const returnCard =

    document

    .getElementById("returnCard");

    const circularCard =

    document

    .getElementById("circularCard");

    switch(APP.layoutMode){

        case "single":

            returnCard.style.display="none";

            circularCard.style.display="none";

            break;

        case "dual":

            returnCard.style.display="block";

            circularCard.style.display="none";

            break;

        case "circular":

            returnCard.style.display="none";

            circularCard.style.display="block";

            break;

    }

}

/* ======================================================
   Generate Preview
====================================================== */

function generatePreview(){

    clearCanvas();

    switch(APP.layoutMode){

        case "single":

            if(typeof drawSingle==="function")

                drawSingle();

            break;

        case "dual":

            if(typeof drawDual==="function")

                drawDual();

            break;

        case "circular":

            if(typeof drawCircular==="function")

                drawCircular();

            break;

    }

}

/* ======================================================
   Update Status
====================================================== */

function updateStatus(message){

    document

    .getElementById("searchStatus")

    .innerText=message;

}

/* ======================================================
   Route Info
====================================================== */

function getRouteNumber(){

    return document

    .getElementById("routeInput")

    .value

    .trim()

    .toUpperCase();

}

function getFare(){

    return document

    .getElementById("priceInput")

    .value

    .trim();

}

function getDestinationTC(){

    return document

    .getElementById("destinationTC")

    .value;

}

function getDestinationEN(){

    return document

    .getElementById("destinationEN")

    .value;

}

/* ======================================================
   Stop List
====================================================== */

function getManualStops(){

    const text=

    document

    .getElementById("stationList")

    .value;

    return text

    .split("\n")

    .filter(

        x=>x.trim()!==""

    );

}

/* ======================================================
   Auto Resize
====================================================== */

window.addEventListener(

    "resize",

    ()=>{

        // 預留

    }

);