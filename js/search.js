// ============================================
// search.js
// RouteMap Generator
// ============================================

class SearchManager {

    constructor(app) {

        this.app = app;

        this.input =
            document.getElementById("stationSearch");

        this.result =
            document.getElementById("searchResult");

        this.currentIndex = -1;
        this.filtered = [];

        this.init();

    }

    init() {

        if (!this.input) return;

        this.input.addEventListener("input", () => {

            this.search(this.input.value);

        });

        this.input.addEventListener("keydown", e => {

            switch (e.key) {

                case "ArrowDown":

                    this.move(1);

                    break;

                case "ArrowUp":

                    this.move(-1);

                    break;

                case "Enter":

                    this.select();

                    break;

            }

        });

    }

    search(keyword) {

        keyword = keyword.trim().toLowerCase();

        this.result.innerHTML = "";

        this.filtered = [];

        this.currentIndex = -1;

        if (keyword.length === 0)
            return;

        this.filtered = this.app.route.stations.filter(station => {

            return (

                station.name.toLowerCase().includes(keyword) ||

                (station.en &&
                    station.en.toLowerCase().includes(keyword))

            );

        });

        this.filtered.forEach((station, index) => {

            const div = document.createElement("div");

            div.className = "search-item";

            div.innerHTML =

                `<strong>${station.name}</strong><br>
                 <small>${station.en || ""}</small>`;

            div.onclick = () => {

                this.focusStation(station);

            };

            this.result.appendChild(div);

        });

    }

    move(step) {

        if (this.filtered.length === 0)
            return;

        this.currentIndex += step;

        if (this.currentIndex < 0)
            this.currentIndex = this.filtered.length - 1;

        if (this.currentIndex >= this.filtered.length)
            this.currentIndex = 0;

        [...this.result.children].forEach((el, i) => {

            el.classList.toggle(
                "active",
                i === this.currentIndex
            );

        });

    }

    select() {

        if (this.currentIndex < 0)
            return;

        this.focusStation(

            this.filtered[this.currentIndex]

        );

    }

    focusStation(station) {

        this.result.innerHTML = "";

        this.input.value = station.name;

        if (this.app.renderer) {

            this.app.renderer.highlightStation(station.id);

        }

        if (this.app.canvas) {

            const canvas = this.app.canvas;

            const x = station.x || 0;
            const y = station.y || 0;

            canvas.panTo({

                x,
                y

            });

        }

    }

    clear() {

        this.result.innerHTML = "";

        this.input.value = "";

        this.filtered = [];

    }

}

window.SearchManager = SearchManager;