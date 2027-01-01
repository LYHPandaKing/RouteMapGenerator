/* 下載前一次確認：同一瀏覽工作階段只提示一次，跨路線圖／站牌頁共用。 */
(function () {
    var STORAGE_KEY = "waypost-download-consent-v1";
    var accepted = false;
    var pendingAction = null;
    var dialog = null;

    try {
        accepted = sessionStorage.getItem(STORAGE_KEY) === "accepted";
    } catch (err) {
        accepted = false;
    }

    function markAccepted() {
        accepted = true;
        try {
            sessionStorage.setItem(STORAGE_KEY, "accepted");
        } catch (err) {
            /* 私隱模式等情況未能儲存時，至少今頁不再重複提示。 */
        }
    }

    function finish(shouldDownload) {
        var action = pendingAction;
        pendingAction = null;
        if (!shouldDownload || !action) return;
        markAccepted();
        action();
    }

    function buildDialog() {
        dialog = document.createElement("dialog");
        dialog.className = "download-consent-dialog";
        dialog.setAttribute("aria-labelledby", "downloadConsentTitle");
        dialog.innerHTML =
            '<h3 id="downloadConsentTitle">下載前確認</h3>' +
            '<p>生成檔案屬 Waypost 非官方復刻，與各巴士公司無關，未獲授權、認可或背書。請核對官方資料；未經授權，不得冒認為官方文件、公開張貼或誤導公眾。</p>' +
            '<p class="download-consent-once">今次瀏覽只會確認一次。</p>' +
            '<div class="row">' +
            '<button type="button" data-download-consent="cancel">取消</button>' +
            '<button type="button" class="primary" data-download-consent="accept">明白並下載</button>' +
            '</div>';
        document.body.appendChild(dialog);
        dialog.addEventListener("click", function (event) {
            var button = event.target.closest("[data-download-consent]");
            if (!button) return;
            var shouldDownload =
                button.getAttribute("data-download-consent") === "accept";
            dialog.close();
            finish(shouldDownload);
        });
        dialog.addEventListener("cancel", function () {
            finish(false);
        });
        return dialog;
    }

    window.confirmWaypostDownload = function (action) {
        if (accepted) {
            action();
            return;
        }
        if (pendingAction) return;
        pendingAction = action;
        if (!dialog) buildDialog();
        if (typeof dialog.showModal === "function") {
            dialog.showModal();
            var cancel = dialog.querySelector('[data-download-consent="cancel"]');
            if (cancel) cancel.focus();
            return;
        }
        var shouldDownload = window.confirm(
            "生成檔案屬 Waypost 非官方復刻，與各巴士公司無關，未獲授權、認可或背書。" +
            "請核對官方資料；未經授權，不得冒認為官方文件、公開張貼或誤導公眾。\n\n" +
            "今次瀏覽只會確認一次。是否繼續下載？");
        finish(shouldDownload);
    };
})();
