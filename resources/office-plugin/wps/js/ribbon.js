// WPS Writer ribbon callbacks. This file runs inside the WPS add-in host.
var LX_RIBBON_IMAGES = {
  btnAddEditCitation: 'images/citation.svg',
  btnAddEditBib: 'images/bibliography.svg',
  btnTakeover: 'images/takeover.svg',
  btnRefresh: 'images/refresh.svg',
  btnPref: 'images/preferences.svg',
  btnAddNote: 'images/note.svg',
  btnUnlink: 'images/unlink.svg',
  btnExport: 'images/export.svg',
  btnAbout: 'images/about.svg'
};

function GetUrlPath() {
  var value = decodeURI(document.location.toString());
  if (value.indexOf('/') >= 0) value = value.substring(0, value.lastIndexOf('/'));
  return value;
}

function IsResidentEnabled() {
  var cfg = window.__LX_CONFIG__ || {};
  return cfg.resident === true;
}

function OnAddinLoad(ribbonUI) {
  try {
    window.Application.ribbonUI = ribbonUI;
  } catch (error) {
    /* ribbonUI is optional for the task pane flow */
  }
  try {
    var app = window.Application;
    if (app && app.ApiEvent && typeof app.ApiEvent.AddApiEventListener === 'function') {
      app.ApiEvent.AddApiEventListener('DocumentOpen', function () {
        SyncResidentFromService(true);
      });
      app.ApiEvent.AddApiEventListener('DocumentNew', function () {
        SyncResidentFromService(true);
      });
    }
  } catch (error) {
    /* document events are optional */
  }
  setTimeout(function () {
    SyncResidentFromService(true);
  }, 800);
  return true;
}

function SyncResidentFromService(openAfter) {
  var cfg = window.__LX_CONFIG__ || {};
  if (!cfg.apiBase || typeof fetch !== 'function') {
    if (openAfter) OpenLiteratureXTaskPaneIfResident();
    return;
  }
  var settled = false;
  var timer = setTimeout(function () {
    if (settled) return;
    settled = true;
    if (openAfter) OpenLiteratureXTaskPaneIfResident();
  }, 1500);
  function finish(data) {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (data && typeof data.resident === 'boolean') cfg.resident = data.resident;
    if (openAfter) OpenLiteratureXTaskPaneIfResident();
  }
  try {
    fetch(cfg.apiBase + '/api/plugin/status', {
      headers: { 'X-LiteratureX-Token': cfg.token || '' }
    })
      .then(function (response) {
        return response && response.ok ? response.json() : null;
      })
      .then(function (data) {
        finish(data);
      })
      .catch(function () {
        finish(null);
      });
  } catch (error) {
    finish(null);
  }
}

function OpenLiteratureXTaskPaneIfResident() {
  if (!IsResidentEnabled()) return;
  OpenLiteratureXTaskPane('citation', true);
}

function GetImage(control) {
  var id = control && control.Id ? control.Id : '';
  return LX_RIBBON_IMAGES[id] || 'images/citation.svg';
}

function TaskPaneUrl(mode) {
  var url = GetUrlPath() + '/ui/taskpane.html';
  if (mode) url += '?mode=' + encodeURIComponent(mode);
  return url;
}

function RememberMode(mode) {
  try {
    window.Application.PluginStorage.setItem('literaturex_mode', mode || 'citation');
  } catch (error) {
    /* PluginStorage is optional */
  }
}

function OpenLiteratureXTaskPane(mode, silent) {
  var app = window.Application;
  if (!app) {
    if (!silent) alert('WPS 加载项尚未就绪，请重启 WPS 后再试。');
    return;
  }
  var url = TaskPaneUrl(mode);
  RememberMode(mode);
  try {
    var existingId = app.PluginStorage.getItem('literaturex_taskpane_id');
    if (existingId) {
      var existing = null;
      try {
        existing = app.GetTaskPane(existingId);
      } catch (error) {
        existing = null;
      }
      if (existing) {
        try {
          if (typeof existing.Navigate === 'function') existing.Navigate(url);
        } catch (error) {
          /* older WPS builds do not expose Navigate */
        }
        existing.Visible = true;
        return;
      }
    }
    var pane = app.CreateTaskPane(url);
    app.PluginStorage.setItem('literaturex_taskpane_id', pane.ID);
    pane.Visible = true;
    try {
      if (app.Enum && app.Enum.msoCTPDockPositionRight != null) {
        pane.DockPosition = app.Enum.msoCTPDockPositionRight;
      }
    } catch (error) {
      /* docking is best effort */
    }
  } catch (error) {
    if (!silent) {
      alert('无法打开 LiteratureX 任务窗格：' + (error && error.message ? error.message : error));
    }
  }
}

function OnAction(control) {
  var id = control && control.Id ? control.Id : '';
  switch (id) {
    case 'btnAddEditCitation':
    case 'btnLiteratureXCitation':
    case 'btnLiteratureXInsert':
      OpenLiteratureXTaskPane('citation');
      break;
    case 'btnAddEditBib':
      OpenLiteratureXTaskPane('bibliography');
      break;
    case 'btnTakeover':
      OpenLiteratureXTaskPane('takeover');
      break;
    case 'btnRefresh':
      OpenLiteratureXTaskPane('refresh');
      break;
    case 'btnPref':
      OpenLiteratureXTaskPane('preferences');
      break;
    case 'btnAddNote':
      OpenLiteratureXTaskPane('note');
      break;
    case 'btnExport':
      OpenLiteratureXTaskPane('export');
      break;
    case 'btnUnlink':
      alert('文献引用以纯文本插入，当前文档没有需要解除的字段代码。');
      break;
    case 'btnAbout':
      OpenLiteratureXTaskPane('about');
      break;
    default:
      break;
  }
  return true;
}
