(function () {
  'use strict';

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
        var client = window.supabase.createClient(config.url, config.anonKey);
        window.GTG_SUPABASE = client;
        return client.auth.getSession().then(function (result) {
          if (result.error) throw result.error;
          return client;
        });
      });
  });
})();
