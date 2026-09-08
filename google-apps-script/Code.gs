/**
 * Multi-sender, least-privilege Google Sheet CRM bridge.
 *
 * Required Script Property:
 *   CRM_SYNC_SECRET = random 32+ character secret
 *
 * Recommended Script Properties:
 *   CRM_SHEET_NAME = GTM list
 *   CRM_STATUS_HEADER = Ishan Status
 *   CRM_ALLOWED_STATUS_HEADERS = Ishan Status,Rishabh Status
 *
 * Each app sender is mapped to exactly one allowed status column.
 * The webhook cannot write any non-allowlisted status column.
 */

var MAX_POST_BYTES_ = 50000;
var MAX_ROWS_RETURNED_ = 2000;

function doPost(e) {
  var lock = LockService.getDocumentLock();

  try {
    var raw = (e && e.postData && e.postData.contents) || "";

    if (!raw || raw.length > MAX_POST_BYTES_) {
      return jsonResponse_({ ok: false, error: "Invalid request." });
    }

    var payload = JSON.parse(raw);
    var props = PropertiesService.getScriptProperties();
    var expectedSecret = props.getProperty("CRM_SYNC_SECRET");

    if (
      !expectedSecret ||
      expectedSecret.length < 32 ||
      String(payload.secret || "") !== expectedSecret
    ) {
      return jsonResponse_({ ok: false, error: "Unauthorized" });
    }

    var operation = String(payload.operation || "upsert");
    if (operation !== "upsert" && operation !== "list") {
      return jsonResponse_({ ok: false, error: "Invalid operation." });
    }

    var sheetName = props.getProperty("CRM_SHEET_NAME") || "GTM list";
    var defaultStatusHeader =
      props.getProperty("CRM_STATUS_HEADER") || "Ishan Status";
    var allowedStatusHeaders = parseAllowedStatusHeaders_(
      props.getProperty("CRM_ALLOWED_STATUS_HEADERS") ||
        "Ishan Status,Rishabh Status"
    );

    var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = spreadsheet.getSheetByName(sheetName);

    if (!sheet) {
      return jsonResponse_({ ok: false, error: "CRM sheet unavailable." });
    }

    var lastColumn = Math.max(sheet.getLastColumn(), 1);
    var headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
    var index = headerIndex_(headers);

    var required = ["Company", "Name", "Title", "Linkedin", "Notes"];

    for (var i = 0; i < required.length; i++) {
      if (index[required[i]] === undefined) {
        return jsonResponse_({ ok: false, error: "CRM schema mismatch." });
      }
    }

    for (var h = 0; h < allowedStatusHeaders.length; h++) {
      if (index[allowedStatusHeaders[h]] === undefined) {
        return jsonResponse_({
          ok: false,
          error: "Allowed CRM status column is missing."
        });
      }
    }

    if (operation === "list") {
      return listRows_(
        sheet,
        index,
        defaultStatusHeader,
        allowedStatusHeaders,
        lastColumn
      );
    }

    var requestedStatusHeader = String(
      payload.status_header || defaultStatusHeader
    ).trim();

    if (allowedStatusHeaders.indexOf(requestedStatusHeader) === -1) {
      return jsonResponse_({ ok: false, error: "Status column not allowed." });
    }

    if (!lock.tryLock(5000)) {
      return jsonResponse_({ ok: false, error: "CRM busy. Retry." });
    }

    var lastRow = sheet.getLastRow();
    var matchRow = null;

    var targetLinkedIn = normalizeLinkedIn_(payload.linkedin || "");
    var targetName = normalizeText_(payload.name || "");
    var targetCompany = normalizeText_(payload.company || "");

    if (!targetName || !targetCompany) {
      return jsonResponse_({ ok: false, error: "Missing required CRM fields." });
    }

    if (lastRow >= 2) {
      var rows = sheet
        .getRange(2, 1, lastRow - 1, lastColumn)
        .getDisplayValues();

      for (var r = 0; r < rows.length; r++) {
        var rowLinkedIn = normalizeLinkedIn_(
          rows[r][index["Linkedin"]] || ""
        );

        if (
          targetLinkedIn &&
          rowLinkedIn &&
          targetLinkedIn === rowLinkedIn
        ) {
          matchRow = r + 2;
          break;
        }
      }

      if (!matchRow) {
        for (var r2 = 0; r2 < rows.length; r2++) {
          var rowName = normalizeText_(rows[r2][index["Name"]] || "");
          var rowCompany = normalizeText_(
            rows[r2][index["Company"]] || ""
          );

          if (
            rowName === targetName &&
            rowCompany === targetCompany
          ) {
            matchRow = r2 + 2;
            break;
          }
        }
      }
    }

    if (!matchRow) {
      matchRow = Math.max(lastRow + 1, 2);
    }

    setCellText_(sheet, matchRow, index, "Company", payload.company, 300);
    setCellText_(sheet, matchRow, index, "Name", payload.name, 300);
    setCellText_(sheet, matchRow, index, "Title", payload.title, 500);
    setCellText_(sheet, matchRow, index, "Linkedin", payload.linkedin, 1000);
    setCellText_(
      sheet,
      matchRow,
      index,
      requestedStatusHeader,
      payload.status,
      200
    );

    if (payload.note) {
      var notesCell = sheet.getRange(matchRow, index["Notes"] + 1);
      var existing = notesCell.getDisplayValue() || "";
      var note = safeCellText_(payload.note, 3000);

      if (note && existing.indexOf(note) === -1) {
        var stamp = Utilities.formatDate(
          new Date(),
          Session.getScriptTimeZone() || "Asia/Calcutta",
          "yyyy-MM-dd"
        );

        var combined = existing
          ? existing + "\n[" + stamp + "] " + note
          : "[" + stamp + "] " + note;

        notesCell.setValue(safeCellText_(combined, 20000));
      }
    }

    SpreadsheetApp.flush();

    return jsonResponse_({
      ok: true,
      row: matchRow,
      status_header: requestedStatusHeader,
      message: "CRM updated"
    });
  } catch (error) {
    console.error(error);
    return jsonResponse_({ ok: false, error: "CRM request failed." });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {}
  }
}

function parseAllowedStatusHeaders_(raw) {
  var values = String(raw || "")
    .split(",")
    .map(function(value) {
      return value.trim();
    })
    .filter(function(value) {
      return Boolean(value);
    });

  var unique = [];
  for (var i = 0; i < values.length; i++) {
    if (unique.indexOf(values[i]) === -1) unique.push(values[i]);
  }

  return unique;
}

function listRows_(
  sheet,
  index,
  defaultStatusHeader,
  allowedStatusHeaders,
  lastColumn
) {
  var lastRow = Math.min(sheet.getLastRow(), MAX_ROWS_RETURNED_ + 1);

  if (lastRow < 2) {
    return jsonResponse_({ ok: true, rows: [] });
  }

  var values = sheet
    .getRange(2, 1, lastRow - 1, lastColumn)
    .getDisplayValues();

  var rows = [];

  for (var r = 0; r < values.length; r++) {
    var company = safeOutput_(values[r][index["Company"]], 300);
    var name = safeOutput_(values[r][index["Name"]], 300);

    if (!company || !name) continue;

    var senderStatuses = {};

    for (var h = 0; h < allowedStatusHeaders.length; h++) {
      var statusHeader = allowedStatusHeaders[h];
      senderStatuses[statusHeader] = safeOutput_(
        values[r][index[statusHeader]],
        200
      );
    }

    rows.push({
      row: r + 2,
      company: company,
      name: name,
      title: safeOutput_(values[r][index["Title"]], 500),
      linkedin: safeOutput_(values[r][index["Linkedin"]], 1000),
      status:
        index[defaultStatusHeader] === undefined
          ? ""
          : safeOutput_(values[r][index[defaultStatusHeader]], 200),
      sender_statuses: senderStatuses,
      notes: safeOutput_(values[r][index["Notes"]], 5000)
    });
  }

  return jsonResponse_({ ok: true, rows: rows });
}

function headerIndex_(headers) {
  var result = {};

  for (var i = 0; i < headers.length; i++) {
    result[String(headers[i]).trim()] = i;
  }

  return result;
}

function safeCellText_(value, maxLength) {
  var text = String(value == null ? "" : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .slice(0, maxLength);

  if (/^[=+\-@]/.test(text)) {
    text = "'" + text;
  }

  return text;
}

function safeOutput_(value, maxLength) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .slice(0, maxLength)
    .trim();
}

function setCellText_(sheet, row, index, header, value, maxLength) {
  sheet
    .getRange(row, index[header] + 1)
    .setValue(safeCellText_(value, maxLength));
}

function normalizeText_(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function normalizeLinkedIn_(value) {
  var url = String(value || "")
    .trim()
    .toLowerCase();

  url = url.split("?")[0].split("#")[0];

  return url.replace(/\/+$/, "");
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
