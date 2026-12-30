/* Uygulama içi tarayıcıda web bildirimi yoktur. Bu köprü aynı adları iPhone'un kendi bildirimine bağlar;
   böylece sitedeki alarm kodu hiç değişmeden çalışır. */
(function() {
  var sor = function(is) { return window.webkit.messageHandlers.aji.postMessage(is); };
  function Notification() {}
  Notification.permission = 'default';
  Notification.requestPermission = function() { return sor('iste').then(function(d) { return (Notification.permission = d); }); };
  sor('izin').then(function(d) {
    Notification.permission = d;
    if (typeof window.renderSkor === 'function') window.renderSkor();
  }).catch(function() {});

  function abone() {
    return sor('adres').then(function(a) {
      if (!a) return null;
      var u = 'https://api.push.apple.com/3/device/' + a;
      return { endpoint: u, toJSON: function() { return { endpoint: u }; } };
    });
  }
  var kayit = {
    pushManager: { getSubscription: abone, subscribe: function() { return abone().then(function(a) { if (!a) throw new Error('adres yok'); return a; }); } },
    showNotification: function() { return Promise.resolve(); } // uygulama açıkken haberi sayfa gösterir
  };
  function koy(o, ad, d) { Object.defineProperty(o, ad, { value: d, configurable: true }); }
  koy(window, 'Notification', Notification);
  koy(window, 'PushManager', function PushManager() {});
  koy(navigator, 'serviceWorker', {
    ready: Promise.resolve(kayit),
    register: function() { return Promise.resolve(kayit); },
    getRegistration: function() { return Promise.resolve(kayit); }
  });
})();
