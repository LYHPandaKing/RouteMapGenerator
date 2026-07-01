// api.js

const Api = (() => {

    let projectData = {
        routes: [],
        settings: {
            paper: "A4",
            orientation: "portrait"
        }
    };

    // 取得資料
    function getData() {
        return projectData;
    }

    // 設定資料
    function setData(data) {
        projectData = data;
    }

    // 新專案
    function newProject() {
        projectData = {
            routes: [],
            settings: {
                paper: "A4",
                orientation: "portrait"
            }
        };
    }

    // 載入 JSON
    async function loadJSON(file) {

        return new Promise((resolve, reject) => {

            const reader = new FileReader();

            reader.onload = function(e) {

                try {

                    const json = JSON.parse(e.target.result);

                    projectData = json;

                    resolve(projectData);

                } catch(err) {

                    reject(err);

                }

            };

            reader.readAsText(file);

        });

    }

    // 儲存 JSON
    function saveJSON(filename = "project.json") {

        const blob = new Blob(
            [
                JSON.stringify(projectData, null, 2)
            ],
            {
                type: "application/json"
            }
        );

        const url = URL.createObjectURL(blob);

        const a = document.createElement("a");

        a.href = url;
        a.download = filename;

        a.click();

        URL.revokeObjectURL(url);

    }

    // 匯出 RouteMap
    function exportProject() {

        saveJSON("RouteMap.json");

    }

    return {

        getData,

        setData,

        newProject,

        loadJSON,

        saveJSON,

        exportProject

    };

})();