(function () {
  'use strict';
  if (window.GTG_SUPABASE_READY) return;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = function () { reject(new Error('Could not load ' + src)); };
      document.head.appendChild(script);
    });
  }

  function loadConfig() {
    if (window.GTG_SUPABASE_CONFIG) return Promise.resolve();
    return loadScript('supabase-config.js');
  }

  // Supabase's default localStorage key is shared by every tab. Signing into a
  // second role there replaces the first tab's session. Use sessionStorage so
  // each tab keeps its own account while still surviving reloads in that tab.
  function tabAuthStorage() {
    var tabId;
    try {
      tabId = sessionStorage.getItem('gtg-tab-auth-id');
      if (!tabId) {
        tabId = (window.crypto && window.crypto.randomUUID)
          ? window.crypto.randomUUID()
          : String(Date.now()) + '-' + Math.random().toString(36).slice(2);
        sessionStorage.setItem('gtg-tab-auth-id', tabId);
      }
    } catch (e) {
      tabId = 'tab-' + Math.random().toString(36).slice(2);
    }
    return {
      getItem: function (key) { try { return sessionStorage.getItem(key); } catch (e) { return null; } },
      setItem: function (key, value) { try { sessionStorage.setItem(key, value); } catch (e) { /* unavailable */ } },
      removeItem: function (key) { try { sessionStorage.removeItem(key); } catch (e) { /* unavailable */ } },
      tabId: tabId
    };
  }

  window.GTG_SUPABASE_READY = loadConfig().then(function () {
    var config = window.GTG_SUPABASE_CONFIG || {};
    if (!config.url || !config.anonKey ||
        config.url.indexOf('YOUR_PROJECT_ID') !== -1 ||
        config.anonKey.indexOf('YOUR_SUPABASE') !== -1) {
      throw new Error('Set your Supabase project URL and publishable/anon key in supabase-config.js.');
    }

    return loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2')
      .then(function () {
        if (!window.supabase || !window.supabase.createClient) {
          throw new Error('The Supabase JavaScript client did not initialize.');
        }
        var storage = tabAuthStorage();
        var client = window.supabase.createClient(config.url, config.anonKey, {
          auth: {
            storage: storage,
            storageKey: 'gtg-auth-' + storage.tabId,
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        });
        window.GTG_SUPABASE = client;
        return client.auth.getSession().then(function (result) {
          if (result.error) throw result.error;
          return client;
        });
      });
  });
})();
