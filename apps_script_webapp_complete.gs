const OKIRAKUBIN_SHARED_TOKEN = "okirakubin_drive_folder_20260527_K7mQp9xR2vL8sT4nY6bF";

const OKIRAKUBIN_TEMP_LABEL_FOLDER_ID = "17tUIUddSseVdkAOcx1hLnNCwXi_HsL6r";
const OKIRAKUBIN_PRINT_LABEL_FOLDER_ID = "1AugIZZDUKlQDcXpD5CZLrYogOQudjlUq";
const OKIRAKUBIN_SORTED_LABEL_FOLDER_ID = "1qOIHxnY3c4UegAf8JRhT6TkEuOolCW46";

function doGet(e) {
  try {
    const params = e && e.parameter ? e.parameter : {};
    if (params.action) {
      return routeAction_(params, false);
    }

    return json_({
      ok: true,
      message: "okirakubin Web API is running.",
      version: "2026-08-14-discord-file"
    });
  } catch (error) {
    return json_({
      ok: false,
      error: error && error.message ? error.message : String(error)
    });
  }
}

function testDiscordAuthorization() {
  const response = UrlFetchApp.fetch("https://discord.com", {
    method: "get",
    muteHttpExceptions: true
  });

  Logger.log(response.getResponseCode());
}

function authorizeOkirakubinGas() {
  const response = UrlFetchApp.fetch("https://www.google.com/generate_204", {
    muteHttpExceptions: true
  });

  DriveApp.getRootFolder().getName();
  const tempSpreadsheet = SpreadsheetApp.create("okirakubin_authorization_check");
  DriveApp.getFileById(tempSpreadsheet.getId()).setTrashed(true);
  ScriptApp.getOAuthToken();

  return {
    ok: true,
    status: response.getResponseCode(),
    message: "Authorization check completed."
  };
}

function doPost(e) {
  try {
    const body = parseBody_(e);
    return routeAction_(body, true);
  } catch (error) {
    return json_({
      ok: false,
      error: error && error.message ? error.message : String(error)
    });
  }
}

function routeAction_(body, requireToken) {
  if (requireToken && String(body.token || "") !== OKIRAKUBIN_SHARED_TOKEN) {
    return json_({ ok: false, error: "token mismatch." });
  }

  const action = String(body.action || "");

  if (action === "discordNotifyFile") {
    return handleDiscordNotifyFile_(body);
  }

  if (action === "discordNotifyDriveFile") {
    return handleDiscordNotifyDriveFile_(body);
  }

  if (action === "backupTemporaryLabel") {
    return handleBackupTemporaryLabel_(body);
  }

  if (action === "saveSourceLabel" && requireToken) return saveSourceLabel_(body);
  if (action === "readSourceLabel" && requireToken) return readPrintLabel_(body, "source");
  if (action === "saveSortedLabel" && requireToken) return readPrintLabel_(body, "sort");
  if (action === "finalizeSortedLabel" && requireToken) return readPrintLabel_(body, "finalize");

  if (action === "savePrintLabel" && requireToken) {
    return savePrintLabel_(body);
  }
  if (action === "readPrintLabel" && requireToken) {
    return readPrintLabel_(body);
  }

  if (action === "discordNotify") {
    return handleDiscordNotify_(body);
  }

  if (action === "readAirReceiptFolder" && requireToken) {
    return readAirReceiptFolder_(body);
  }

  if (action === "ocrTrackingScreenshot") {
    return handleOcrTrackingScreenshot_(body);
  }

  if (action === "createDriveFolder") {
    return handleCreateDriveFolder_(body);
  }

  if (action === "checkProductPhotoFolders" && requireToken) {
    return checkProductPhotoFolders_(body);
  }

  if (action === "exportInspectionResultsToSheet") {
    return handleExportInspectionResultsToSheet_(body);
  }

  return json_({
    ok: false,
    error: "unsupported GAS action: " + (action || "empty")
  });
}

function parseBody_(e) {
  const params = e && e.parameter ? e.parameter : {};
  const raw = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
  try {
    const body = JSON.parse(raw || "{}");
    return Object.assign({}, params, body);
  } catch (error) {
    throw new Error("Failed to parse JSON body.");
  }
}

function checkProductPhotoFolders_(body) {
  var actor = String(body.actorUid || "");
  var member = String(body.memberUid || "");
  var token = String(body.idToken || "");
  var validKey = function (key) { return /^[A-Za-z0-9_-]{1,128}$/.test(key); };
  if (!token || !validKey(actor) || !validKey(member) || !Array.isArray(body.productIds) || body.productIds.length > 15) {
    return json_({ ok: false, error: "Invalid photo check request." });
  }

  var database = "https://okirakubin-manager-default-rtdb.asia-southeast1.firebasedatabase.app";
  var read = function (path) {
    var response = UrlFetchApp.fetch(database + "/" + path + ".json?auth=" + encodeURIComponent(token), {
      muteHttpExceptions: true
    });
    if (response.getResponseCode() !== 200) return null;
    return JSON.parse(response.getContentText());
  };
  try {
    var account = UrlFetchApp.fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=AIzaSyDCBb3FK_mXoeWCCI2-BJlPIMPwwOxG-kI", {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify({ idToken: token }),
      muteHttpExceptions: true
    });
    if (account.getResponseCode() !== 200) {
      return json_({ ok: false, error: "Administrator access required." });
    }
    var accounts = JSON.parse(account.getContentText()).users || [];
    if (!accounts[0] || accounts[0].localId !== actor || !read("admins/" + actor)) {
      return json_({ ok: false, error: "Administrator access required." });
    }
    var results = body.productIds.filter(validKey).map(function (id) {
      var productPath = "products/" + member + "/" + id;
      var url = String(read(productPath + "/photoUrl") || "").trim();
      var saved = read(productPath + "/photoFolderStatus");
      if (saved && saved.url === url && saved.count > 0 && saved.bytes > 0) {
        return { id: id, url: url, count: saved.count, bytes: saved.bytes };
      }
      var isDriveUrl = url.toLowerCase().indexOf("https://drive.google.com/") === 0;
      var folderId = isDriveUrl ? extractFolderId_(url) : "";
      if (!folderId) return { id: id, url: url, unavailable: true };
      try {
        var resourceKey = String(url).match(/[?&]resourcekey=([A-Za-z0-9_-]+)/i);
        var folder = resourceKey ? DriveApp.getFolderByIdAndResourceKey(folderId, resourceKey[1]) : DriveApp.getFolderById(folderId);
        var files = folder.getFiles();
        var count = 0;
        var bytes = 0;
        while (files.hasNext()) {
          var file = files.next();
          if (file.isTrashed() || !file.getMimeType().startsWith("image/")) continue;
          var size = file.getSize();
          if (size <= 0) continue;
          count++;
          bytes += size;
        }
        if (count > 0) {
          var record = { url: url, count: count, bytes: bytes, checkedAt: Date.now() };
          var response = UrlFetchApp.fetch(database + "/" + productPath + "/photoFolderStatus.json?auth=" + encodeURIComponent(token), {
            method: "put",
            contentType: "application/json",
            payload: JSON.stringify(record),
            muteHttpExceptions: true
          });
          if (response.getResponseCode() !== 200) {
            return { id: id, url: url, count: count, bytes: bytes, saveFailed: true };
          }
        }
        return { id: id, url: url, count: count, bytes: bytes };
      } catch (error) {
        return { id: id, url: url, unavailable: true };
      }
    });
    return json_({ ok: true, results: results });
  } catch (error) {
    return json_({ ok: false, error: "Photo folder check failed." });
  }
}

function handleCreateDriveFolder_(body) {
  const driveBaseUrl = String(body.driveBaseUrl || "").trim();
  const folderName = sanitizeName_(body.folderName || "");

  if (!driveBaseUrl) {
    return json_({ ok: false, error: "Drive base URL is not set." });
  }

  if (!folderName) {
    return json_({ ok: false, error: "Folder name is empty." });
  }

  const rootFolderId = extractFolderId_(driveBaseUrl);
  if (!rootFolderId) {
    return json_({ ok: false, error: "Google Drive URL置き場には、実在するGoogle DriveのフォルダURLを設定してください。" });
  }

  let rootFolder;
  try {
    rootFolder = DriveApp.getFolderById(rootFolderId);
  } catch (error) {
    return json_({
      ok: false,
      error: "Google Drive URL置き場の親フォルダが見つかりません。管理者画面の会員設定で、実在するDriveフォルダURLを設定し、GASを実行しているGoogleアカウントに編集権限を付与してください。"
    });
  }

  const folder = getOrCreateSubFolder_(rootFolder, folderName);

  return json_({
    ok: true,
    folderName: folder.getName(),
    folderUrl: folder.getUrl(),
    folderId: folder.getId()
  });
}

function airReceiptFileDateMatches_(name, date) {
  var target = date.split("-").map(Number);
  var pattern = /(?:^|[^0-9])((?:19|20)\d{2})(?:[-_.年 ](\d{1,2})[-_.月 ](\d{1,2})日?|[ _.-]?([01]\d)([0-3]\d))(?=$|[^0-9])/g;
  var normalized = String(name || "").normalize("NFKC");
  var match;
  while ((match = pattern.exec(normalized)) !== null) {
    if (Number(match[1]) === target[0] && Number(match[2] || match[4]) === target[1] && Number(match[3] || match[5]) === target[2]) return true;
  }
  return false;
}

function airReceiptOnlyText_(text) {
  var raw = String(text || "").normalize("NFKC").replace(/\r/g, "").replace(/￥/g, "¥");
  var receipts = [];
  raw.split(/\f/).forEach(function (page) {
    var title = /^[ \t]*領\s*収\s*書(?:[ \t]+[^\n]*)?[ \t]*$/gm;
    var headings = [];
    var match;
    while ((match = title.exec(page)) !== null) headings.push(match.index);
    if (!headings.length && /郵便物\s*引受\s*合計\s*通数/.test(page) && /非\s*課\s*税\s*計/.test(page)) headings.push(0);
    headings.forEach(function (start, index) {
      var section = page.slice(start, index + 1 < headings.length ? headings[index + 1] : page.length);
      // A missing or malformed total still needs to reach the administrator for correction.
      var end = /^\s*合\s*計\s*[¥\\]?\s*(?:\d{1,3}(?:,\s*\d{3})+|\d+)(?:円)?(?=\s|$)/m.exec(section);
      var candidate = (end ? section.slice(0, end.index + end[0].length) : section).trim();
      if (candidate) receipts.push(candidate);
    });
  });
  if (!receipts.length) throw new Error("領収書と記載されたページを読み取れませんでした。");
  var monetary = receipts.filter(function (section) {
    return /国際\s*エア\s*パケット|郵便物\s*引受\s*合計\s*通数|非\s*課\s*税\s*計|小\s*計|@\s*\d/.test(section);
  });
  return (monetary.length ? monetary : receipts).join("\n\n");
}

function readAirReceiptFolder_(body) {
  var actorUid = String(body.actorUid || "");
  var memberUid = String(body.memberUid || "");
  var token = String(body.idToken || "");
  var date = String(body.date || "");
  var validKey = function (value) { return /^[A-Za-z0-9_-]{1,128}$/.test(value); };
  if (!token || !validKey(actorUid) || !validKey(memberUid) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return json_({ ok: false, error: "Invalid receipt request." });
  }
  try {
    var account = UrlFetchApp.fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=AIzaSyDCBb3FK_mXoeWCCI2-BJlPIMPwwOxG-kI", {
      method: "post", contentType: "application/json", payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true
    });
    var users = account.getResponseCode() === 200 ? JSON.parse(account.getContentText()).users || [] : [];
    var base = "https://okirakubin-manager-default-rtdb.asia-southeast1.firebasedatabase.app/";
    var read = function (path) {
      var response = UrlFetchApp.fetch(base + path + ".json?auth=" + encodeURIComponent(token), { muteHttpExceptions: true });
      return response.getResponseCode() === 200 ? JSON.parse(response.getContentText()) : null;
    };
    if (!users[0] || users[0].localId !== actorUid || !read("admins/" + actorUid)) {
      return json_({ ok: false, error: "管理者権限を確認できませんでした。" });
    }
    var url = String(read("memberSettings/" + memberUid + "/airReceiptFolderUrl") || "").trim();
    var folderId = /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]+(?:[/?#].*)?$/.test(url) ? extractFolderId_(url) : "";
    if (!folderId) throw new Error("Receipt folder URL is unavailable.");
    var resourceKey = url.match(/[?&]resourcekey=([A-Za-z0-9_-]+)/i);
    var folder = resourceKey ? DriveApp.getFolderByIdAndResourceKey(folderId, resourceKey[1]) : DriveApp.getFolderById(folderId);
    var files = folder.getFiles();
    var matching = [];
    while (files.hasNext()) {
      var file = files.next();
      if (!file.isTrashed() && airReceiptFileDateMatches_(file.getName(), date)) matching.push(file);
    }
    if (matching.length > 15) throw new Error("More than 15 dated receipts in the folder. Please check the filenames.");
    var results = matching.map(function (file) {
      var mime = file.getMimeType();
      if (mime !== "application/pdf" && !/^image\/(jpeg|png|gif|bmp|webp)$/.test(mime)) throw new Error("Unsupported receipt file: " + file.getName());
      if (file.getSize() <= 0 || file.getSize() > 10 * 1024 * 1024) throw new Error("Invalid receipt size: " + file.getName());
      var tempId = "";
      try {
        var temp = createOcrGoogleDoc_(file.getBlob(), sanitizeName_(file.getName()));
        tempId = temp.id;
        var text = airReceiptOnlyText_(DocumentApp.openById(tempId).getBody().getText());
        return { fileId: file.getId(), name: file.getName(), text: text };
      } catch (error) {
        throw new Error(file.getName() + ": " + (error.message || String(error)));
      } finally {
        if (tempId) DriveApp.getFileById(tempId).setTrashed(true);
      }
    });
    return json_({ ok: true, files: results });
  } catch (error) {
    return json_({ ok: false, error: error.message || String(error) });
  }
}

function handleOcrTrackingScreenshot_(body) {
  const imageBase64 = String(body.imageBase64 || "").trim();
  const fileName = sanitizeName_(body.fileName || "yupack_tracking_screenshot.png") || "yupack_tracking_screenshot.png";
  const mimeType = String(body.mimeType || "image/png").trim();

  if (!imageBase64) {
    return json_({ ok: false, error: "OCR image is empty." });
  }

  let tempFileId = "";

  try {
    const bytes = Utilities.base64Decode(imageBase64);
    const blob = Utilities.newBlob(bytes, mimeType, fileName);

    const tempFile = createOcrGoogleDoc_(blob, fileName);

    tempFileId = tempFile.id;
    const doc = DocumentApp.openById(tempFileId);
    const text = doc.getBody().getText();
    const records = parseTrackingRecords_(text);

    return json_({
      ok: true,
      records: records,
      text: text
    });
  } catch (error) {
    return json_({
      ok: false,
      error: "OCR failed. Enable Drive API in Apps Script advanced services. detail: " + (error && error.message ? error.message : String(error))
    });
  } finally {
    if (tempFileId) {
      try {
        DriveApp.getFileById(tempFileId).setTrashed(true);
      } catch (trashError) {
        // Ignore temporary file cleanup failures.
      }
    }
  }
}

function createOcrGoogleDoc_(blob, fileName) {
  const title = "tmp_okirakubin_ocr_" + Date.now() + "_" + fileName;

  if (typeof Drive !== "undefined" && Drive.Files && Drive.Files.insert) {
    return Drive.Files.insert({
      title: title,
      mimeType: MimeType.GOOGLE_DOCS
    }, blob, {
      ocr: true,
      ocrLanguage: "ja"
    });
  }

  return createOcrGoogleDocWithUrlFetch_(blob, title);
}

function createOcrGoogleDocWithUrlFetch_(blob, title) {
  const boundary = "okirakubin_ocr_" + Date.now();
  const metadata = {
    name: title,
    mimeType: "application/vnd.google-apps.document"
  };

  const delimiter = "\r\n--" + boundary + "\r\n";
  const closeDelimiter = "\r\n--" + boundary + "--";

  const payload = Utilities.newBlob(
    delimiter +
    "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
    JSON.stringify(metadata) +
    delimiter +
    "Content-Type: " + blob.getContentType() + "\r\n\r\n"
  ).getBytes()
    .concat(blob.getBytes())
    .concat(Utilities.newBlob(closeDelimiter).getBytes());

  const response = UrlFetchApp.fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&ocrLanguage=ja&fields=id,name",
    {
      method: "post",
      contentType: "multipart/related; boundary=" + boundary,
      headers: {
        Authorization: "Bearer " + ScriptApp.getOAuthToken()
      },
      payload: payload,
      muteHttpExceptions: true
    }
  );

  const status = response.getResponseCode();
  const text = response.getContentText() || "";

  if (status < 200 || status >= 300) {
    throw new Error("Drive API upload failed. status=" + status + " " + text.slice(0, 300));
  }

  const result = JSON.parse(text || "{}");
  if (!result.id) {
    throw new Error("Drive API upload did not return file id. " + text.slice(0, 300));
  }

  return result;
}

function parseTrackingRecords_(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map(function(line) { return normalizeSpace_(line); })
    .filter(Boolean);

  const records = [];

  lines.forEach(function(line, index) {
    const trackingNumbers = extractTrackingNumbers_(line);
    if (!trackingNumbers.length) return;

    const nearby = lines.slice(Math.max(0, index - 3), Math.min(lines.length, index + 4));
    const nearbyText = nearby.join(" ");
    const postalMatch = nearbyText.match(/\b\d{3}[-\s]?\d{4}\b/);
    const postalCode = postalMatch ? normalizePostalCode_(postalMatch[0]) : "";
    const name = inferName_(nearby, line);

    trackingNumbers.forEach(function(trackingNumber) {
      records.push({
        name: name,
        postalCode: postalCode,
        trackingNumber: trackingNumber
      });
    });
  });

  return uniqueRecords_(records);
}

function extractTrackingNumbers_(text) {
  const matches = String(text || "").match(/(?:\d[\s-]?){11,13}/g) || [];
  const values = matches
    .map(function(value) { return String(value || "").replace(/[^\d]/g, ""); })
    .filter(function(value) { return value.length >= 11 && value.length <= 13; });
  return Array.from(new Set(values));
}

function inferName_(nearbyLines, trackingLine) {
  const candidates = nearbyLines
    .filter(function(line) { return !extractTrackingNumbers_(line).length; })
    .filter(function(line) { return !/\b\d{3}[-\s]?\d{4}\b/.test(line); })
    .filter(function(line) { return !/\u767a\u9001|\u8ffd\u8de1|\u304a\u554f\u3044\u5408\u308f\u305b|\u9001\u308a\u72b6|\u756a\u53f7|\u90f5\u4fbf|\u3012|\u3086\u3046\u30d1\u30c3\u30af|\u30d7\u30ea\u30f3\u30c8|R/.test(line); })
    .map(function(line) { return normalizeSpace_(line).replace(/\u69d8$/, ""); })
    .filter(function(line) { return line.length >= 2 && line.length <= 30; });

  return candidates[0] || "";
}

function uniqueRecords_(records) {
  const seen = {};
  return records.filter(function(record) {
    const key = [record.trackingNumber, record.postalCode, record.name].join("_");
    if (seen[key]) return false;
    seen[key] = true;
    return true;
  });
}

function handleDiscordNotifyFile_(body) {
  const requestId = normalizeRequestId_(body.requestId || "");
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    return json_({
      ok: false, status: 423, retryable: true, retryAfter: 5,
      error: "Discord送信の順番待ちです。",
      requestId: requestId
    });
  }

  try {
    const sent = discordRequestStatus_(requestId);
    if (sent) {
      return json_({ ok: true, alreadySent: true, requestId: requestId });
    }

    const webhookUrl = String(body.webhookUrl || "").trim();
    const message = String(body.message || "").trim();
    const fileBase64 = String(body.fileBase64 || "").trim();
    const fileName = sanitizeName_(body.fileName || "label.png") || "label.png";
    const mimeType = String(body.mimeType || "image/png").trim();

    if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(webhookUrl)) {
      return json_({ ok: false, error: "Invalid Discord Webhook URL." });
    }

    if (!message) {
      return json_({ ok: false, error: "Discord message is empty." });
    }

    if (!fileBase64) {
      return json_({ ok: false, error: "Attachment file is empty." });
    }

    const bytes = Utilities.base64Decode(fileBase64);
    const maxAttempts = 3;
    let lastStatus = 0;
    let lastText = "";
    let lastRetryAfter = 0;
    let lastFetchError = "";

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      let res;
      try {
        const blob = Utilities.newBlob(bytes, mimeType, fileName);
        res = UrlFetchApp.fetch(webhookUrl, {
          method: "post",
          payload: {
            payload_json: JSON.stringify({ content: message.slice(0, 2000) }),
            "files[0]": blob
          },
          muteHttpExceptions: true
        });
      } catch (error) {
        lastStatus = 0;
        lastFetchError = "Discordとの通信に失敗しました。";
        if (attempt < maxAttempts - 1) {
          Utilities.sleep(2000 * (attempt + 1));
          continue;
        }
        break;
      }

      lastStatus = res.getResponseCode();
      lastText = res.getContentText() || "";

      if (lastStatus === 200 || lastStatus === 204) {
        rememberDiscordRequest_(requestId);
        return json_({ ok: true, status: lastStatus, requestId: requestId });
      }

      const retryableStatus = lastStatus === 408 || lastStatus === 409 || lastStatus === 425 || lastStatus === 429 || lastStatus >= 500;
      if (retryableStatus) {
        const retryAfter = lastStatus === 429 ? discordRetryAfterSeconds_(res, lastText, attempt) : (attempt + 1) * 2;
        lastRetryAfter = retryAfter;
        // 混雑時はロックを解放してから呼び出し元で再試行する。
        if (lastStatus !== 429 && attempt < maxAttempts - 1) {
          Utilities.sleep(Math.ceil(retryAfter * 1000));
          continue;
        }
      }

      break;
    }

    return json_({
      ok: false,
      status: lastStatus,
      requestId: requestId,
      retryAfter: lastRetryAfter,
      retryable: lastStatus === 0 || lastStatus === 408 || lastStatus === 409 || lastStatus === 425 || lastStatus === 429 || lastStatus >= 500,
      error: "Discord file notification failed. status=" + lastStatus
        + (lastFetchError ? " " + lastFetchError.slice(0, 240) : "")
        + (lastText ? " " + lastText.slice(0, 240) : "")
    });
  } finally {
    lock.releaseLock();
  }
}

function handleDiscordNotifyDriveFile_(body) {
  const fileId = String(body.fileId || "").trim();
  if (!fileId) {
    return json_({ ok: false, error: "Temporary label file ID is empty." });
  }

  try {
    const file = DriveApp.getFileById(fileId);
    if (file.isTrashed()) {
      return json_({ ok: false, error: "Temporary label file has already been deleted." });
    }
    const blob = file.getBlob();
    return handleDiscordNotifyFile_(Object.assign({}, body, {
      fileName: file.getName() || body.fileName || "label.pdf",
      mimeType: blob.getContentType() || body.mimeType || "application/pdf",
      fileBase64: Utilities.base64Encode(blob.getBytes())
    }));
  } catch (error) {
    return json_({
      ok: false,
      error: "Failed to load temporary label file. " + (error && error.message ? error.message : String(error))
    });
  }
}

function savePrintLabel_(body, folderId) {
  if (typeof folderId === "undefined") folderId = OKIRAKUBIN_PRINT_LABEL_FOLDER_ID;
  var originalName = String(body.fileName || "");
  var safeName = sanitizeName_(originalName.replace(/\.pdf$/i, ""));
  var member = sanitizeName_(String(body.memberFolder || ""));
  var requestId = normalizeRequestId_(body.requestId || "");
  var durable = /^print_drive_overseas_label_[a-f0-9]{64}$/.test(requestId);
  var name = durable ? safeName.slice(0, 90) + "__" + requestId + ".pdf" : safeName.slice(0, 175) + ".pdf";
  var bytes = Utilities.base64Decode(String(body.fileBase64 || ""));
  if (!/\.pdf$/i.test(originalName) || !member || !requestId || bytes.slice(0, 5).join(",") !== "37,80,68,70,45") {
    return json_({ ok: false, error: "印刷用PDFの保存情報が不足しています。" });
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var root = DriveApp.getFolderById(folderId);
    var scheduled = String(body.registeredDate || body.scheduledDate || "");
    var date = /^\d{4}-\d{2}-\d{2}$/.test(scheduled) ? scheduled : Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd");
    var folder = getOrCreatePrintLabelFolder_(getOrCreatePrintLabelFolder_(root, date), member);
    var files = folder.getFilesByName(name);
    while (files.hasNext()) {
      var existing = files.next();
      var description = existing.getDescription();
      if (!existing.isTrashed() && existing.getMimeType() === "application/pdf" && existing.getSize() > 0
        && (description === requestId || (durable && !description))) {
        if (!description) existing.setDescription(requestId);
        return json_({ ok: true, fileId: existing.getId(), fileUrl: existing.getUrl(), registeredDate: date });
      }
    }
    var file = folder.createFile(Utilities.newBlob(bytes, "application/pdf", name));
    file.setDescription(requestId);
    if (file.isTrashed() || file.getSize() !== bytes.length || file.getDescription() !== requestId) {
      throw new Error("Driveに保存したPDFを確認できませんでした。");
    }
    return json_({ ok: true, fileId: file.getId(), fileUrl: file.getUrl(), registeredDate: date });
  } finally {
    lock.releaseLock();
  }
}

function readPrintLabel_(body, mode) {
  if (typeof mode === "undefined") mode = "print";
  var actorUid = String(body.actorUid || "");
  var memberUid = String(body.memberUid || "");
  var productId = String(body.productId || "");
  var token = String(body.idToken || "");
  var validKey = function (value) { return /^[A-Za-z0-9_-]{1,128}$/.test(value); };
  if (!token || !validKey(actorUid) || !validKey(memberUid) || !validKey(productId)) {
    return json_({ ok: false, error: "印刷用ラベルの指定が無効です。" });
  }
  try {
    var account = UrlFetchApp.fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=AIzaSyDCBb3FK_mXoeWCCI2-BJlPIMPwwOxG-kI", {
      method: "post", contentType: "application/json", payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true
    });
    var users = account.getResponseCode() === 200 ? JSON.parse(account.getContentText()).users || [] : [];
    var base = "https://okirakubin-manager-default-rtdb.asia-southeast1.firebasedatabase.app/";
    var read = function (path) {
      var response = UrlFetchApp.fetch(base + path + ".json?auth=" + encodeURIComponent(token), { muteHttpExceptions: true });
      return response.getResponseCode() === 200 ? JSON.parse(response.getContentText()) : null;
    };
    if (!users[0] || users[0].localId !== actorUid || !read("admins/" + actorUid)) {
      return json_({ ok: false, error: "管理者権限を確認できませんでした。" });
    }
    var product = read("products/" + memberUid + "/" + productId);
    var label = product && product.prepaidPrintLabel;
    var requestId = String(body.shipmentRequestId || "");
    if (!product || !requestId || product.shippingRequest !== "海外発送"
      || product.prepaidLabelDiscordRequestId !== requestId) {
      return json_({ ok: false, error: "選択後に発送依頼が変更されました。" });
    }
    if (mode === "finalize") {
      var hasFinalizedLabel = label && label.kind === "print" && label.requestId === requestId;
      if (!hasFinalizedLabel || label.sourceFileId !== body.expectedFileId || label.fileId !== body.sortedFileId) {
        return json_({ ok: false, error: "仕分け済みPDFの登録を確認できません。" });
      }
      var output = DriveApp.getFileById(label.fileId);
      if (output.isTrashed() || !fileHasLabelRoot_(output, [OKIRAKUBIN_SORTED_LABEL_FOLDER_ID])
        || output.getDescription() !== normalizeRequestId_("print_" + requestId)) {
        return json_({ ok: false, error: "仕分け済みPDFを確認できません。" });
      }
      var finalizedSource = DriveApp.getFileById(label.sourceFileId);
      var finalizedMetadata = parseStoredJson_(finalizedSource.getDescription() || "");
      if (finalizedMetadata && finalizedMetadata.requestId === normalizeRequestId_("source_" + requestId)
        && fileHasLabelRoot_(finalizedSource, [OKIRAKUBIN_TEMP_LABEL_FOLDER_ID]) && !finalizedMetadata.expiresAt) {
        finalizedMetadata.expiresAt = Date.now() + 7 * 86400000;
        finalizedSource.setDescription(JSON.stringify(finalizedMetadata));
      }
      return json_({ ok: true });
    }
    if (mode !== "print") {
      var sourceId = product.prepaidLabelBackupFileId;
      if (label && label.requestId === requestId) {
        if (label.kind === "source") {
          sourceId = label.fileId;
        } else if (label.sourceFileId) {
          sourceId = label.sourceFileId;
        }
      }
      if (!validKey(String(sourceId || "")) || sourceId !== body.expectedFileId) {
        return json_({ ok: false, error: "元のPDFと発送依頼の紐づけを確認できません。" });
      }
      var source = DriveApp.getFileById(sourceId);
      var metadata = parseStoredJson_(source.getDescription() || "");
      var validSourceRequest = ["source_" + requestId, "backup_" + requestId, requestId]
        .map(normalizeRequestId_).includes(metadata && metadata.requestId);
      if (source.isTrashed() || source.getMimeType() !== "application/pdf" || !validSourceRequest
        || !fileHasLabelRoot_(source, [OKIRAKUBIN_TEMP_LABEL_FOLDER_ID])) {
        return json_({ ok: false, error: "発送依頼に対応する一時保管PDFを確認できません。" });
      }
      if (mode === "source") return json_({ ok: true, fileBase64: Utilities.base64Encode(source.getBlob().getBytes()),
        originalFileName: product.prepaidLabelFileName || metadata.originalFileName || source.getName(),
        registeredDate: Utilities.formatDate(new Date(metadata.savedAt || source.getDateCreated().getTime()), "Asia/Tokyo", "yyyy-MM-dd") });
      var registeredDate = Utilities.formatDate(new Date(metadata.savedAt || source.getDateCreated().getTime()), "Asia/Tokyo", "yyyy-MM-dd");
      var settings = read("memberSettings/" + memberUid) || {};
      var memberFolder = [settings.managementNumber || memberUid, settings.adminDisplayName || settings.name || ""].filter(Boolean).join("_");
      return savePrintLabel_({ fileName: body.fileName, fileBase64: body.fileBase64,
        memberFolder: memberFolder, registeredDate: registeredDate, requestId: "print_" + requestId },
        OKIRAKUBIN_SORTED_LABEL_FOLDER_ID);
    }
    if (!label || label.kind === "source" || label.requestId !== requestId
      || !validKey(String(label.fileId || "")) || label.fileId !== body.expectedFileId) {
      return json_({ ok: false, error: "印刷用PDFが準備されていません。" });
    }
    var file = DriveApp.getFileById(label.fileId);
    if (file.isTrashed() || !fileHasLabelRoot_(file, [OKIRAKUBIN_PRINT_LABEL_FOLDER_ID, OKIRAKUBIN_SORTED_LABEL_FOLDER_ID])
      || file.getMimeType() !== "application/pdf" || file.getDescription() !== normalizeRequestId_("print_" + requestId)) {
      return json_({ ok: false, error: "発送依頼に対応する印刷用PDFを確認できませんでした。" });
    }
    return json_({ ok: true, fileBase64: Utilities.base64Encode(file.getBlob().getBytes()) });
  } catch (error) {
    return json_({ ok: false, error: "印刷用PDFを読み込めませんでした。" });
  }
}

function fileHasLabelRoot_(file, roots) {
  var parents = file.getParents();
  for (var depth = 0; depth < 3 && parents.hasNext(); depth++) {
    var parent = parents.next();
    if (roots.includes(parent.getId())) return true;
    parents = parent.getParents();
  }
  return false;
}

function saveSourceLabel_(body) {
  var requestId = normalizeRequestId_(body.requestId || "");
  var fileName = String(body.fileName || "");
  var bytes = Utilities.base64Decode(String(body.fileBase64 || ""));
  if (!/^source_drive_overseas_label_[a-f0-9]{64}$/.test(requestId) || !/\.pdf$/i.test(fileName)
    || bytes.slice(0, 5).join(",") !== "37,80,68,70,45") {
    return json_({ ok: false, error: "元のラベルPDFの保存情報が不足しています。" });
  }
  var saved = saveTemporaryLabelFile_(sanitizeName_(fileName), "application/pdf", bytes, requestId, true);
  return json_(Object.assign({ ok: true }, saved));
}

function getOrCreatePrintLabelFolder_(parent, name) {
  var matches = parent.getFoldersByName(name);
  return matches.hasNext() ? matches.next() : parent.createFolder(name);
}

function handleBackupTemporaryLabel_(body) {
  var fileBase64 = String(body.fileBase64 || "").trim();
  var fileName = sanitizeName_(body.fileName || "label.png") || "label.png";
  var mimeType = String(body.mimeType || "image/png").trim();
  var requestId = normalizeRequestId_(body.requestId || "");

  if (!fileBase64) {
    return json_({ ok: false, error: "Backup attachment file is empty." });
  }

  var backup = saveTemporaryLabelFile_(
    fileName,
    mimeType,
    Utilities.base64Decode(fileBase64),
    requestId
  );
  return json_(Object.assign({ ok: true, requestId: requestId }, backup));
}

function saveTemporaryLabelFile_(fileName, mimeType, bytes, requestId, keepForSorting) {
  if (typeof keepForSorting === "undefined") keepForSorting = false;
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return saveTemporaryLabelFileLocked_(fileName, mimeType, bytes, requestId, keepForSorting);
  } finally {
    lock.releaseLock();
  }
}

function saveTemporaryLabelFileLocked_(fileName, mimeType, bytes, requestId, keepForSorting) {
  var root = DriveApp.getFolderById(OKIRAKUBIN_TEMP_LABEL_FOLDER_ID);
  rememberTemporaryLabelFolder_(root.getId());

  var safeRequestId = normalizeRequestId_(requestId || "") || String(Date.now());
  var propertyKey = "OKIRAKUBIN_TEMP_LABEL_" + safeRequestId;
  var existing = parseStoredJson_(PropertiesService.getScriptProperties().getProperty(propertyKey) || "");
  if (existing && existing.fileId) {
    try {
      var existingFile = DriveApp.getFileById(existing.fileId);
      if (!existingFile.isTrashed() && (!keepForSorting ||
        (existingFile.getMimeType() === "application/pdf" && existingFile.getSize() === bytes.length))) return existing;
    } catch (error) {
      // 保存済みファイルが見つからない場合だけ作り直します。
    }
  }

  var savedAt = keepForSorting && Number(existing && existing.savedAt) > 0 ? Number(existing.savedAt) : Date.now();
  var expiresAt = keepForSorting ? 0 : savedAt + (7 * 24 * 60 * 60 * 1000);
  var date = Utilities.formatDate(new Date(savedAt), "Asia/Tokyo", "yyyy-MM-dd");
  if (keepForSorting) {
    PropertiesService.getScriptProperties().setProperty(propertyKey, JSON.stringify({ savedAt: savedAt, registeredDate: date }));
  }
  var tempFolder = getOrCreatePrintLabelFolder_(root, date);
  rememberTemporaryLabelFolder_(tempFolder.getId());
  var storedName = keepForSorting ? safeRequestId + "_" + fileName
    : Utilities.formatDate(new Date(savedAt), okirakubinTimezone_(), "yyyyMMdd_HHmmss")
      + "_" + safeRequestId.slice(0, 48) + "_" + fileName;
  var blob = Utilities.newBlob(bytes, mimeType, storedName);
  var matches = keepForSorting ? tempFolder.getFilesByName(storedName) : null;
  var file = matches && matches.hasNext() ? matches.next() : tempFolder.createFile(blob);
  if (file.isTrashed() || file.getSize() !== bytes.length) throw new Error("一時保管PDFの保存を確認できませんでした。");
  file.setDescription(JSON.stringify({
    type: "okirakubin-temporary-shipping-label",
    requestId: safeRequestId,
    originalFileName: fileName,
    savedAt: savedAt,
    expiresAt: expiresAt
  }));

  var result = {
    fileId: file.getId(),
    fileUrl: file.getUrl(),
    savedAt: savedAt,
    expiresAt: expiresAt,
    registeredDate: date
  };
  PropertiesService.getScriptProperties().setProperty(propertyKey, JSON.stringify(result));
  return result;
}

function rememberTemporaryLabelFolder_(folderId) {
  if (!folderId) return;
  var props = PropertiesService.getScriptProperties();
  var key = "OKIRAKUBIN_TEMP_LABEL_FOLDER_IDS";
  var stored = parseStoredJson_(props.getProperty(key) || "[]");
  var ids = Array.isArray(stored) ? stored.filter(Boolean) : [];
  if (!ids.includes(folderId)) ids.push(folderId);
  props.setProperty(key, JSON.stringify(ids));
}

function cleanupOkirakubinTemporaryLabelFiles() {
  const props = PropertiesService.getScriptProperties();
  const stored = parseStoredJson_(props.getProperty("OKIRAKUBIN_TEMP_LABEL_FOLDER_IDS") || "[]");
  const folderIds = Array.isArray(stored) ? stored.filter(Boolean) : [];
  const now = Date.now();
  let deletedCount = 0;
  let checkedCount = 0;

  folderIds.forEach(function(folderId) {
    let files;
    try {
      files = DriveApp.getFolderById(folderId).getFiles();
    } catch (error) {
      console.warn("一時ラベル保存フォルダを確認できませんでした: " + folderId + " / " + error);
      return;
    }

    while (files.hasNext()) {
      const file = files.next();
      checkedCount += 1;
      const metadata = parseStoredJson_(file.getDescription() || "");
      if (!metadata || metadata.type !== "okirakubin-temporary-shipping-label") continue;
      if (Number(metadata.expiresAt || 0) > 0 && Number(metadata.expiresAt) <= now) {
        file.setTrashed(true);
        if (metadata.requestId) {
          props.deleteProperty("OKIRAKUBIN_TEMP_LABEL_" + normalizeRequestId_(metadata.requestId));
        }
        deletedCount += 1;
      }
    }
  });

  return { ok: true, checkedCount: checkedCount, deletedCount: deletedCount, checkedAt: new Date().toISOString() };
}

function handleDiscordNotify_(body) {
  const requestId = normalizeRequestId_(body.requestId || "");
  const sent = discordRequestStatus_(requestId);
  if (sent) {
    return json_({ ok: true, alreadySent: true, requestId: requestId });
  }

  const result = sendDiscordWebhook_(body.webhookUrl, body.message);
  if (result && result.ok) {
    rememberDiscordRequest_(requestId);
    result.requestId = requestId;
  }
  return json_(result);
}

function sendDiscordWebhook_(webhookUrlRaw, messageRaw) {
  const webhookUrl = String(webhookUrlRaw || "").trim();
  const message = String(messageRaw || "").trim();

  if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(webhookUrl)) {
    return { ok: false, error: "Invalid Discord Webhook URL." };
  }

  if (!message) {
    return { ok: false, error: "Discord message is empty." };
  }

  const payload = JSON.stringify({
    content: message.slice(0, 2000)
  });

  const maxAttempts = 8;
  let lastStatus = 0;
  let lastText = "";
  let lastRetryAfter = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const res = UrlFetchApp.fetch(webhookUrl, {
      method: "post",
      contentType: "application/json",
      payload: payload,
      muteHttpExceptions: true
    });

    lastStatus = res.getResponseCode();
    lastText = res.getContentText() || "";

    if (lastStatus === 200 || lastStatus === 204) {
      return { ok: true, status: lastStatus };
    }

    if (lastStatus === 429 && attempt < maxAttempts - 1) {
      const retryAfter = discordRetryAfterSeconds_(res, lastText, attempt);
      lastRetryAfter = retryAfter;
      Utilities.sleep(Math.min(Math.ceil(retryAfter * 1000), 60000));
      continue;
    }

    break;
  }

  return {
    ok: false,
    status: lastStatus,
    retryAfter: lastRetryAfter,
    error: "Discord notification failed. status=" + lastStatus + (lastText ? " " + lastText.slice(0, 240) : "")
  };
}

function discordRetryAfterSeconds_(response, text, attempt) {
  try {
    const headers = response.getAllHeaders ? response.getAllHeaders() : {};
    const headerValue = headers["Retry-After"] || headers["retry-after"];
    const headerSeconds = Number(headerValue);
    if (Number.isFinite(headerSeconds) && headerSeconds > 0) return headerSeconds;
  } catch (error) {
    // ignore header parse errors
  }

  try {
    const parsed = JSON.parse(text || "{}");
    const retryAfter = Number(parsed.retry_after || parsed.retryAfter || 0);
    if (Number.isFinite(retryAfter) && retryAfter > 0) return retryAfter;
  } catch (error) {
    // ignore body parse errors
  }

  return [3, 8, 15, 30, 45, 60][attempt] || 60;
}

function handleExportInspectionResultsToSheet_(body) {
  const spreadsheetUrl = String(body.spreadsheetUrl || "").trim();
  const sheetName = sanitizeName_(body.sheetName || "検品結果") || "検品結果";
  const rows = Array.isArray(body.rows) ? body.rows : [];
  const appendMode = String(body.appendMode || "").trim();
  const descriptionWebhookUrl = String(body.descriptionWebhookUrl || "").trim();

  if (!spreadsheetUrl) {
    return json_({ ok: false, error: "Spreadsheet URL is not set." });
  }

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openByUrl(spreadsheetUrl);
  } catch (error) {
    const message = error && error.message ? String(error.message) : String(error);
    if (/SpreadsheetApp\.openByUrl|spreadsheets|承認|権限|permission/i.test(message)) {
      return json_({
        ok: false,
        error: "GASのスプレッドシート操作権限が未許可です。Apps Scriptで authorizeOkirakubinGas を実行して許可し、Webアプリを再デプロイしてください。詳細: " + message
      });
    }
    if (/Invalid argument|url/i.test(message)) {
      return json_({
        ok: false,
        error: "GoogleスプレッドシートURLを確認してください。詳細: " + message
      });
    }
    return json_({
      ok: false,
      error: "スプレッドシートを開けませんでした。会員GSSがGAS実行アカウントに共有されているか確認してください。詳細: " + message
    });
  }

  let sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(sheetName);
  }
  const exportedAt = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || "Asia/Tokyo", "yyyy/MM/dd HH:mm:ss");
  const previousHeader = sheet.getLastRow() >= 1
    ? sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function(value) { return String(value || ""); })
    : [];
  const previousIdColumn = previousHeader.indexOf("_商品ID") + 1;
  const previousGeneratedColumn = previousHeader.indexOf("生成結果") + 1;
  const previousStatusColumn = previousHeader.indexOf("生成ステータス") + 1;
  const previousGeneratedAtColumn = previousHeader.indexOf("生成日時") + 1;
  const header = ["出力日", "商品名", "ナンバリング", "検品日", "確認結果", "写真URL", "生成結果", "_商品ID", "生成ステータス", "生成日時"];
  const generatedColumn = 7;
  const idColumn = 8;
  const statusColumn = 9;
  const generatedAtColumn = 10;
  const makeValue = function(row) {
    return [
      exportedAt,
      row.productName || "",
      row.numbering || "",
      row.inspectionDate || "",
      row.confirmationResult || "",
      row.photoUrl || "",
      "",
      row.productId || [row.numbering || "", row.productName || ""].join("_"),
      "",
      ""
    ];
  };

  if (appendMode === "upsert") {
    if (sheet.getLastRow() < 1) {
      sheet.getRange(1, 1, 1, header.length).setValues([header]);
    } else {
      sheet.getRange(1, 1, 1, header.length).setValues([header]);
    }

    const lastRow = sheet.getLastRow();
    const idColumnForLookup = previousIdColumn || header.length;
    const existingIds = lastRow > 1
      ? sheet.getRange(2, idColumnForLookup, lastRow - 1, 1).getValues().map(function(value) { return String(value[0] || ""); })
      : [];

    rows.forEach(function(row) {
      const value = makeValue(row);
      const productId = String(value[idColumn - 1] || "");
      const existingIndex = existingIds.indexOf(productId);
      if (existingIndex >= 0) {
        const targetRow = existingIndex + 2;
        const previousGeneratedResult = previousGeneratedColumn
          ? sheet.getRange(targetRow, previousGeneratedColumn).getValue()
          : "";
        const keepGeneratedResult = looksLikeUrl_(previousGeneratedResult) ? "" : previousGeneratedResult;
        const keepStatus = keepGeneratedResult && previousStatusColumn
          ? sheet.getRange(targetRow, previousStatusColumn).getValue()
          : "";
        const keepGeneratedAt = keepGeneratedResult && previousGeneratedAtColumn
          ? sheet.getRange(targetRow, previousGeneratedAtColumn).getValue()
          : "";
        sheet.getRange(targetRow, 1, 1, 6).setValues([value.slice(0, 6)]);
        sheet.getRange(targetRow, generatedColumn).setValue(keepGeneratedResult);
        sheet.getRange(targetRow, idColumn).setValue(productId);
        sheet.getRange(targetRow, statusColumn).setValue(keepStatus);
        sheet.getRange(targetRow, generatedAtColumn).setValue(keepGeneratedAt);
      } else {
        sheet.appendRow(value);
        existingIds.push(productId);
      }
    });
  } else {
    const values = [header].concat(rows.map(makeValue));
    sheet.clearContents();
    sheet.getRange(1, 1, values.length, header.length).setValues(values);
  }

  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, header.length).setFontWeight("bold").setBackground("#e9eef6");
  clearSurplusSheetColumns_(sheet, header.length);
  sheet.showColumns(1, header.length);
  sheet.showColumns(generatedColumn);
  sheet.hideColumns(idColumn);

  let descriptionNotificationOk = null;
  let descriptionNotificationError = "";
  if (descriptionWebhookUrl) {
    const notification = notifyDescriptionGenerator_(descriptionWebhookUrl, {
      spreadsheetUrl: spreadsheetUrl,
      sheetName: sheetName,
      memberName: String(body.memberName || ""),
      memberEmail: String(body.memberEmail || ""),
      productIds: rows.map(function(row) {
        return row.productId || [row.numbering || "", row.productName || ""].join("_");
      }).filter(Boolean)
    });
    descriptionNotificationOk = notification.ok === true;
    descriptionNotificationError = notification.error || "";
  }

  return json_({
    ok: true,
    rowCount: rows.length,
    sheetName: sheetName,
    spreadsheetUrl: spreadsheetUrl,
    descriptionNotificationOk: descriptionNotificationOk,
    descriptionNotificationError: descriptionNotificationError
  });
}

function clearSurplusSheetColumns_(sheet, headerLength) {
  const lastColumn = sheet.getLastColumn();
  const lastRow = Math.max(sheet.getLastRow(), 1);
  if (lastColumn <= headerLength) return;
  sheet.getRange(1, headerLength + 1, lastRow, lastColumn - headerLength).clearContent();
}

function looksLikeUrl_(value) {
  return /^https?:\/\//i.test(String(value || "").trim());
}

function notifyDescriptionGenerator_(webhookUrl, payload) {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/.test(webhookUrl)) {
    return { ok: false, error: "商品文生成通知URLがApps ScriptのWebアプリURLではありません。" };
  }

  try {
    const response = UrlFetchApp.fetch(webhookUrl, {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify(Object.assign({
        action: "generateOkirakubinDescriptions",
        source: "okirakubin"
      }, payload)),
      muteHttpExceptions: true
    });
    const status = response.getResponseCode();
    const text = response.getContentText() || "";
    let parsed = {};

    try {
      parsed = text ? JSON.parse(text) : {};
    } catch (error) {
      return { ok: false, error: "商品文生成GASの返却がJSONではありません。status=" + status + " " + text.slice(0, 180) };
    }

    if (status < 200 || status >= 300 || parsed.ok === false) {
      return { ok: false, error: parsed.error || "商品文生成GASへの通知に失敗しました。status=" + status };
    }

    return {
      ok: true,
      generatedCount: parsed.generatedCount || 0,
      message: parsed.message || ""
    };
  } catch (error) {
    return { ok: false, error: error && error.message ? error.message : String(error) };
  }
}

function getOrCreateSubFolder_(parent, name) {
  const iterator = parent.getFoldersByName(name);
  return iterator.hasNext() ? iterator.next() : parent.createFolder(name);
}

function extractFolderId_(input) {
  const value = String(input || "").trim();
  let match = value.match(/\/folders\/([A-Za-z0-9_-]+)/);
  if (match) return match[1];
  match = value.match(/[?&]id=([A-Za-z0-9_-]+)/);
  if (match) return match[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(value) ? value : "";
}

function sanitizeName_(value) {
  return String(value || "")
    .trim()
    .replace(/[\/\\<>:"|?*\u0000-\u001F]/g, "_")
    .replace(/\s{2,}/g, " ")
    .slice(0, 180);
}

function normalizePostalCode_(value) {
  return String(value || "").replace(/[^\d]/g, "");
}

function normalizeSpace_(value) {
  return String(value || "").replace(/[\s\u3000]+/g, " ").trim();
}

function normalizeRequestId_(value) {
  return String(value || "").trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120);
}

function discordRequestStatus_(requestId) {
  if (!requestId) return false;
  try {
    return CacheService.getScriptCache().get("discord_sent_" + requestId) === "1";
  } catch (error) {
    return false;
  }
}

function rememberDiscordRequest_(requestId) {
  if (!requestId) return;
  try {
    CacheService.getScriptCache().put("discord_sent_" + requestId, "1", 21600);
  } catch (error) {
    // Cache failures should not make a successful Discord send look failed.
  }
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}



/**
 * 17時のDiscord定時連絡トリガーと、送信漏れ確認用のバックアップトリガーを作り直します。
 * Apps Script画面でこの関数を1回だけ実行してください。
 */
function setupOkirakubinDailyDiscordTrigger() {
  const handlers = {
    sendOkirakubinScheduledDiscordNotifications: true,
    watchOkirakubinScheduledDiscordNotifications: true
  };

  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    const handler = trigger.getHandlerFunction ? trigger.getHandlerFunction() : "";
    if (handlers[handler]) {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  PropertiesService.getScriptProperties().deleteProperty("OKIRAKUBIN_SCHEDULED_DISCORD_BACKUP_STATE");

  const hour = Number(getScriptProperty_("OKIRAKUBIN_SCHEDULED_DISCORD_HOUR", "17"));
  const timezone = okirakubinTimezone_();

  ScriptApp.newTrigger("sendOkirakubinScheduledDiscordNotifications")
    .timeBased()
    .everyDays(1)
    .atHour(hour)
    .nearMinute(0)
    .inTimezone(timezone)
    .create();

  ScriptApp.newTrigger("watchOkirakubinScheduledDiscordNotifications")
    .timeBased()
    .everyMinutes(5)
    .inTimezone(timezone)
    .create();

  return {
    ok: true,
    message: "Daily Discord trigger and backup watcher were set.",
    scheduledHour: hour,
    timezone: timezone,
    triggerCount: getOkirakubinScheduledDiscordTriggerStatus().triggerCount
  };
}

/**
 * 時間トリガー用。今日の未送信Discord通知だけを送ります。
 */
function sendOkirakubinScheduledDiscordNotifications() {
  try {
    cleanupOkirakubinTemporaryLabelFiles();
  } catch (error) {
    console.warn("一時保存した発送ラベルの自動削除に失敗しました。", error);
  }
  return runOkirakubinScheduledDiscordNotifications_("daily-trigger");
}

/**
 * 送信漏れ確認用。17時台に最大3回、未送信が残っていないか確認します。
 */
function watchOkirakubinScheduledDiscordNotifications() {
  const hour = Number(getScriptProperty_("OKIRAKUBIN_SCHEDULED_DISCORD_HOUR", "17"));
  const now = new Date();
  const currentHour = Number(Utilities.formatDate(now, okirakubinTimezone_(), "H"));
  const today = okirakubinTodayString_();

  if (currentHour < hour) {
    return {
      ok: true,
      skipped: true,
      reason: "Before scheduled hour.",
      currentHour: currentHour,
      scheduledHour: hour
    };
  }

  if (currentHour > hour) {
    return {
      ok: true,
      skipped: true,
      reason: "Scheduled backup window has closed.",
      currentHour: currentHour,
      scheduledHour: hour
    };
  }

  const backupCheck = registerOkirakubinScheduledDiscordBackupCheck_(today);
  if (!backupCheck.allowed) {
    return {
      ok: true,
      skipped: true,
      reason: "Scheduled backup check limit reached.",
      date: today,
      backupCheckCount: backupCheck.count,
      backupCheckLimit: backupCheck.limit
    };
  }

  const pending = getOkirakubinPendingDiscordSummary_(today);
  if (pending.unsentItemCount === 0) {
    return {
      ok: true,
      skipped: true,
      reason: "No unsent notifications for today.",
      date: today,
      targetMemberCount: 0,
      unsentItemCount: 0,
      backupCheckCount: backupCheck.count,
      backupCheckLimit: backupCheck.limit
    };
  }

  return runOkirakubinScheduledDiscordNotifications_("backup-watcher");
}

function okirakubinScheduledDiscordBackupState_(date) {
  const stored = parseStoredJson_(getScriptProperty_("OKIRAKUBIN_SCHEDULED_DISCORD_BACKUP_STATE", ""));
  const limitValue = Number(getScriptProperty_("OKIRAKUBIN_SCHEDULED_DISCORD_BACKUP_LIMIT", "3"));
  const limit = Number.isFinite(limitValue) && limitValue >= 0 ? Math.floor(limitValue) : 3;
  return {
    date: date,
    count: stored && stored.date === date ? Math.max(0, Number(stored.count || 0)) : 0,
    limit: limit
  };
}

function registerOkirakubinScheduledDiscordBackupCheck_(date) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    const busyState = okirakubinScheduledDiscordBackupState_(date);
    return {
      allowed: false,
      busy: true,
      count: busyState.count,
      limit: busyState.limit
    };
  }

  try {
    const state = okirakubinScheduledDiscordBackupState_(date);
    if (state.count >= state.limit) {
      return { allowed: false, count: state.count, limit: state.limit };
    }
    state.count += 1;
    PropertiesService.getScriptProperties().setProperty(
      "OKIRAKUBIN_SCHEDULED_DISCORD_BACKUP_STATE",
      JSON.stringify({ date: date, count: state.count, checkedAt: new Date().toISOString() })
    );
    return { allowed: true, count: state.count, limit: state.limit };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 当日の未送信件数をFirebaseの現在値から確認します。
 * 過去の実行結果ではなく現在のキューを参照し、17時処理の空振り後も再確認できるようにします。
 */
function getOkirakubinPendingDiscordSummary_(date) {
  const queue = firebaseGet_("discordNotificationQueue") || {};
  const members = firebaseGet_("members") || {};
  const settings = firebaseGet_("memberSettings") || {};
  const summary = {
    date: date,
    memberCount: 0,
    targetMemberCount: 0,
    unsentItemCount: 0,
    missingWebhookMemberCount: 0
  };

  Object.keys(members).forEach(function(uid) {
    if (members[uid] !== true) return;
    summary.memberCount += 1;
    const items = Object.values(queue && queue[uid] && queue[uid][date] ? queue[uid][date] : {})
      .filter(function(item) { return item && item.sent !== true; });
    if (!items.length) return;
    summary.targetMemberCount += 1;
    summary.unsentItemCount += items.length;
    if (!String((settings[uid] || {}).discordWebhookUrl || "").trim()) {
      summary.missingWebhookMemberCount += 1;
    }
  });

  return summary;
}

function runOkirakubinScheduledDiscordNotifications_(source) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    return {
      ok: true,
      skipped: true,
      reason: "Another scheduled notification process is running.",
      date: okirakubinTodayString_(),
      source: source
    };
  }

  try {
    const result = sendOkirakubinDiscordNotificationsByDate_(okirakubinTodayString_(), "scheduled");
    rememberOkirakubinScheduledDiscordResult_(Object.assign({}, result, {
      source: source
    }));
    return result;
  } catch (error) {
    const failureResult = {
      ok: false,
      source: source,
      date: okirakubinTodayString_(),
      error: error && error.message ? error.message : String(error)
    };
    rememberOkirakubinScheduledDiscordResult_(failureResult);
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function rememberOkirakubinScheduledDiscordResult_(result) {
  const payload = Object.assign({
    ranAt: new Date().toISOString(),
    timezone: okirakubinTimezone_()
  }, result || {});
  PropertiesService.getScriptProperties().setProperty("OKIRAKUBIN_LAST_SCHEDULED_DISCORD_RESULT", JSON.stringify(payload));
}

/**
 * 手動テスト用。Apps Script画面から実行できます。
 */
function testOkirakubinScheduledDiscordNotificationsToday() {
  return sendOkirakubinDiscordNotificationsByDate_(okirakubinTodayString_(), "scheduled");
}

/**
 * トリガー設定と直近実行結果の確認用。
 */
function getOkirakubinScheduledDiscordTriggerStatus() {
  const triggers = ScriptApp.getProjectTriggers()
    .map(function(trigger) {
      return trigger.getHandlerFunction ? trigger.getHandlerFunction() : "";
    })
    .filter(function(handler) {
      return handler === "sendOkirakubinScheduledDiscordNotifications"
        || handler === "watchOkirakubinScheduledDiscordNotifications";
    });

  return {
    ok: true,
    triggerCount: triggers.length,
    handlers: triggers,
    scheduledHour: Number(getScriptProperty_("OKIRAKUBIN_SCHEDULED_DISCORD_HOUR", "17")),
    timezone: okirakubinTimezone_(),
    lastResult: getScriptProperty_("OKIRAKUBIN_LAST_SCHEDULED_DISCORD_RESULT", "")
  };
}

function diagnoseOkirakubinScheduledDiscordNotifications() {
  const date = okirakubinTodayString_();
  const status = getOkirakubinScheduledDiscordTriggerStatus();
  const props = PropertiesService.getScriptProperties();
  const backupState = okirakubinScheduledDiscordBackupState_(date);
  const result = {
    ok: true,
    checkedAt: new Date().toISOString(),
    date: date,
    currentHour: Number(Utilities.formatDate(new Date(), okirakubinTimezone_(), "H")),
    timezone: okirakubinTimezone_(),
    triggerStatus: status,
    hasDatabaseSecret: !!props.getProperty("OKIRAKUBIN_DATABASE_SECRET"),
    hasServiceAccountJson: !!props.getProperty("OKIRAKUBIN_SERVICE_ACCOUNT_JSON"),
    hasDatabaseUrl: !!props.getProperty("OKIRAKUBIN_DATABASE_URL"),
    firebaseReadable: false,
    memberCount: 0,
    targetMemberCount: 0,
    unsentItemCount: 0,
    missingWebhookMemberCount: 0,
    backupCheckCount: backupState.count,
    backupCheckLimit: backupState.limit,
    errors: []
  };

  try {
    const pending = getOkirakubinPendingDiscordSummary_(date);
    result.firebaseReadable = true;
    result.memberCount = pending.memberCount;
    result.targetMemberCount = pending.targetMemberCount;
    result.unsentItemCount = pending.unsentItemCount;
    result.missingWebhookMemberCount = pending.missingWebhookMemberCount;
    const lastResult = parseStoredJson_(status.lastResult);
    result.staleCompletedResult = !!(
      lastResult
      && lastResult.ok === true
      && lastResult.date === date
      && pending.unsentItemCount > 0
    );
  } catch (error) {
    result.ok = false;
    result.errors.push(error && error.message ? error.message : String(error));
  }

  PropertiesService.getScriptProperties().setProperty("OKIRAKUBIN_LAST_SCHEDULED_DISCORD_DIAGNOSIS", JSON.stringify(result));
  console.log(
    "[お気楽便 定時連絡診断] triggerCount=%s / firebaseReadable=%s / targetMemberCount=%s / unsentItemCount=%s / missingWebhookMemberCount=%s / backupCheckCount=%s/%s / ok=%s",
    result.triggerStatus.triggerCount,
    result.firebaseReadable,
    result.targetMemberCount,
    result.unsentItemCount,
    result.missingWebhookMemberCount,
    result.backupCheckCount,
    result.backupCheckLimit,
    result.ok
  );
  console.log(JSON.stringify(result, null, 2));
  return result;
}

function sendOkirakubinDiscordNotificationsByDate_(date, mode) {
  const queue = firebaseGet_("discordNotificationQueue") || {};
  const members = firebaseGet_("members") || {};
  const settings = firebaseGet_("memberSettings") || {};
  const loginUsers = firebaseGet_("loginUsers") || {};
  const updates = {};
  const results = [];
  let sentMemberCount = 0;
  let sentItemCount = 0;
  let skippedItemCount = 0;

  Object.keys(members).forEach(function(uid) {
    if (members[uid] !== true) return;

    const dayMap = queue && queue[uid] && queue[uid][date] ? queue[uid][date] : {};
    const items = Object.keys(dayMap)
      .map(function(id) { return dayMap[id]; })
      .filter(function(item) { return item && item.sent !== true; })
      .sort(function(a, b) { return Number(a.createdAt || 0) - Number(b.createdAt || 0); });

    if (!items.length) return;

    const memberSettings = settings[uid] || {};
    const loginUser = loginUsers[uid] || {};
    const webhookUrl = String(memberSettings.discordWebhookUrl || "").trim();

    if (!webhookUrl) {
      skippedItemCount += items.length;
      results.push({ uid: uid, ok: false, error: "Webhook URL is not set.", count: items.length });
      return;
    }

    const member = {
      uid: uid,
      name: loginUser.name || memberSettings.name || loginUser.email || uid,
      email: loginUser.email || memberSettings.email || "",
      managementNumber: memberSettings.managementNumber || ""
    };

    const message = buildOkirakubinDiscordDailyMessage_(member, date, items, mode);
    const requestId = discordBatchRequestId_(mode, date, uid, items);
    const sent = handleDiscordNotify_({
      webhookUrl: webhookUrl,
      message: message,
      requestId: requestId
    });
    const parsed = parseGasJsonOutput_(sent);

    if (!parsed.ok) {
      skippedItemCount += items.length;
      results.push({ uid: uid, ok: false, error: parsed.error || "Discord send failed.", count: items.length });
      return;
    }

    items.forEach(function(item) {
      const itemId = item.id || "";
      if (!itemId) return;
      updates["discordNotificationQueue/" + uid + "/" + date + "/" + itemId + "/sent"] = true;
      updates["discordNotificationQueue/" + uid + "/" + date + "/" + itemId + "/sentAt"] = Date.now();
      updates["discordNotificationQueue/" + uid + "/" + date + "/" + itemId + "/sentBy"] = "gas-scheduled";
      updates["discordNotificationQueue/" + uid + "/" + date + "/" + itemId + "/sentMode"] = mode;
    });

    sentMemberCount += 1;
    sentItemCount += items.length;
    results.push({ uid: uid, ok: true, count: items.length });
    Utilities.sleep(1500);
  });

  if (Object.keys(updates).length) {
    firebasePatch_("", updates);
  }

  return {
    ok: results.every(function(item) { return item.ok === true; }),
    date: date,
    mode: mode,
    sentMemberCount: sentMemberCount,
    sentItemCount: sentItemCount,
    skippedItemCount: skippedItemCount,
    results: results
  };
}

function discordBatchRequestId_(mode, date, uid, items) {
  const source = [
    mode,
    date,
    uid,
    items.map(function(item) { return String(item.id || ""); }).sort().join("|")
  ].join("_");
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, source, Utilities.Charset.UTF_8)
    .map(function(value) { return (value + 256).toString(16).slice(-2); })
    .join("");
  return "discord_batch_" + digest;
}

function parseStoredJson_(value) {
  try {
    return value ? JSON.parse(value) : null;
  } catch (error) {
    return null;
  }
}

function buildOkirakubinDiscordDailyMessage_(member, date, items, mode) {
  const storedItems = items.filter(function(item) { return item.eventType === "stored"; });
  const shippedItems = items.filter(function(item) { return item.eventType === "shipped"; });
  const title = mode === "scheduled" ? "【お気楽便 本日の定時連絡】" : "【お気楽便 本日の追加連絡】";
  const lines = [
    title,
    mode === "manual" ? "定時連絡後に完了した内容を追加でお知らせします。" : "",
    mode === "manual" ? "" : "",
    "■ 保管商品へ移動：" + storedItems.length + "件",
    "",
    "■ 発送完了：" + shippedItems.length + "件"
  ];

  return lines.filter(function(line, index) { return line || index > 0; }).join("\n").trim();
}

function firebaseGet_(path) {
  const response = firebaseFetch_(path, "get");
  return response && response.ok ? response.value : null;
}

function installOkirakubinOverseasLabelDigest() {
  const handler = "sendOkirakubinOverseasLabelDigest";
  if (!getScriptProperty_("OKIRAKUBIN_OVERSEAS_LABEL_WEBHOOK_URL", "")) {
    throw new Error("OKIRAKUBIN_OVERSEAS_LABEL_WEBHOOK_URL を設定してください。");
  }
  if (!ScriptApp.getProjectTriggers().some(function(trigger) { return trigger.getHandlerFunction() === handler; })) {
    ScriptApp.newTrigger(handler).timeBased().everyMinutes(5).create();
  }
}

function sendOkirakubinOverseasLabelDigest() {
  const timezone = "Asia/Tokyo";
  const now = new Date();
  if (Utilities.formatDate(now, timezone, "HH") !== "17") return;
  const webhook = getScriptProperty_("OKIRAKUBIN_OVERSEAS_LABEL_WEBHOOK_URL", "");
  if (!webhook) return;
  const day = Utilities.formatDate(now, timezone, "yyyy-MM-dd");
  const stateKey = "OKIRAKUBIN_OVERSEAS_LABEL_DIGEST_DATE";
  const properties = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const previousDay = properties.getProperty(stateKey);
    if (previousDay === day) return;
    const until = Date.parse(day + "T17:00:00+09:00");
    const previousCutoff = Date.parse(previousDay + "T17:00:00+09:00");
    const since = Number.isFinite(previousCutoff) ? previousCutoff : until - 86400000;
    const requests = collectOkirakubinOverseasLabelRequests_(firebaseGet_("products") || {}, since, until);
    if (requests.length) {
      const result = sendDiscordWebhook_(webhook, formatOkirakubinOverseasLabelDigest_(day, requests));
      if (!result.ok) throw new Error("海外発送ラベルの定時通知に失敗しました。");
    }
    properties.setProperty(stateKey, day);
  } finally {
    lock.releaseLock();
  }
}

function collectOkirakubinOverseasLabelRequests_(productsByMember, since, until) {
  const requests = new Map();
  Object.entries(productsByMember).forEach(function(pair) {
    const uid = pair[0];
    Object.values(pair[1] || {}).forEach(function(product) {
      const label = product && product.prepaidPrintLabel;
      const requestedAt = Number(product && product.shippingRequestedAt);
      if (!product || product.shippingRequest !== "海外発送" || !label || label.delivery !== "drive" || !label.fileId
        || !label.requestId || label.requestId !== product.prepaidLabelDiscordRequestId
        || !(requestedAt >= since && requestedAt < until)) return;
      const key = JSON.stringify([uid, label.requestId]);
      const numberings = product.shipmentGroupNumberings || product.numbering || product.orderNumber || "—";
      requests.set(key, { numberings: numberings, service: product.serviceType === "ebay" ? "eBay" : "カメラ" });
    });
  });
  return Array.from(requests.values());
}

function formatOkirakubinOverseasLabelDigest_(day, requests) {
  const clean = function(value) { return String(value).replace(/[\r\n<>@]/g, " ").slice(0, 70); };
  const lines = requests.slice(0, 16).map(function(item) {
    return "・" + item.service + " / " + clean(item.numberings);
  });
  if (requests.length > lines.length) lines.push("ほか " + (requests.length - lines.length) + "件");
  return ["【海外発送ラベル】" + day + " 17時分", "Drive保存済み " + requests.length + "件"]
    .concat(lines, ["発送待ち情報から確認・印刷してください。", "カメラ https://szkyem.github.io/okirakubin/admin.html", "eBay https://szkyem.github.io/okirakubin/admin-ebay.html"])
    .join("\n");
}

function firebasePatch_(path, value) {
  return firebaseFetch_(path, "patch", value);
}

function firebaseFetch_(path, method, value) {
  const url = firebaseUrl_(path);
  const options = {
    method: method,
    muteHttpExceptions: true
  };

  if (method !== "get") {
    options.contentType = "application/json";
    options.payload = JSON.stringify(value || {});
  }

  const response = UrlFetchApp.fetch(url, options);
  const status = response.getResponseCode();
  const text = response.getContentText() || "";
  let parsed = null;

  try {
    parsed = text ? JSON.parse(text) : null;
  } catch (error) {
    throw new Error("Firebase response is not JSON. status=" + status + " " + text.slice(0, 240));
  }

  if (status < 200 || status >= 300) {
    throw new Error("Firebase request failed. status=" + status + " " + text.slice(0, 240));
  }

  return { ok: true, status: status, value: parsed };
}

function firebaseUrl_(path) {
  const databaseUrl = getScriptProperty_("OKIRAKUBIN_DATABASE_URL", "https://okirakubin-manager-default-rtdb.asia-southeast1.firebasedatabase.app").replace(/\/$/, "");
  const cleanPath = String(path || "").replace(/^\/+|\/+$/g, "");
  const url = databaseUrl + "/" + (cleanPath ? cleanPath.split("/").map(encodeURIComponent).join("/") : "") + ".json";
  const token = firebaseAccessToken_();
  const separator = url.indexOf("?") >= 0 ? "&" : "?";
  return url + separator + token.name + "=" + encodeURIComponent(token.value);
}

function firebaseAccessToken_() {
  const databaseSecret = getScriptProperty_("OKIRAKUBIN_DATABASE_SECRET", "");
  if (databaseSecret) return { name: "auth", value: databaseSecret };

  const serviceAccountJson = getScriptProperty_("OKIRAKUBIN_SERVICE_ACCOUNT_JSON", "");
  if (serviceAccountJson) return { name: "access_token", value: serviceAccountAccessToken_(serviceAccountJson) };

  throw new Error("Set OKIRAKUBIN_DATABASE_SECRET or OKIRAKUBIN_SERVICE_ACCOUNT_JSON in Script Properties.");
}

function serviceAccountAccessToken_(serviceAccountJson) {
  const cache = CacheService.getScriptCache();
  const cached = cache.get("okirakubin_firebase_access_token");
  if (cached) return cached;

  const serviceAccount = JSON.parse(serviceAccountJson);
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claim = {
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  };
  const unsigned = base64Url_(JSON.stringify(header)) + "." + base64Url_(JSON.stringify(claim));
  const signature = Utilities.computeRsaSha256Signature(unsigned, serviceAccount.private_key);
  const jwt = unsigned + "." + Utilities.base64EncodeWebSafe(signature).replace(/=+$/g, "");

  const response = UrlFetchApp.fetch("https://oauth2.googleapis.com/token", {
    method: "post",
    payload: {
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt
    },
    muteHttpExceptions: true
  });

  const status = response.getResponseCode();
  const text = response.getContentText() || "";
  const result = JSON.parse(text || "{}");
  if (status < 200 || status >= 300 || !result.access_token) {
    throw new Error("Failed to get service account access token. status=" + status + " " + text.slice(0, 240));
  }

  cache.put("okirakubin_firebase_access_token", result.access_token, 3300);
  return result.access_token;
}

function base64Url_(value) {
  return Utilities.base64EncodeWebSafe(value).replace(/=+$/g, "");
}

function getScriptProperty_(key, fallback) {
  const value = PropertiesService.getScriptProperties().getProperty(key);
  return value == null || value === "" ? fallback : value;
}

function okirakubinTodayString_() {
  return Utilities.formatDate(new Date(), okirakubinTimezone_(), "yyyy-MM-dd");
}

function okirakubinTimezone_() {
  return getScriptProperty_("OKIRAKUBIN_SCHEDULED_DISCORD_TIMEZONE", "Asia/Tokyo");
}

function parseGasJsonOutput_(output) {
  try {
    if (output && typeof output.getContent === "function") {
      return JSON.parse(output.getContent() || "{}");
    }
    if (typeof output === "string") return JSON.parse(output || "{}");
    return output || {};
  } catch (error) {
    return { ok: false, error: "GAS response parse failed." };
  }
}
