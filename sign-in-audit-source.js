/* Supplies the owner dashboard Audit Logs card with successful sign-ins. */
(function () {
  'use strict';
  window.GTG_AUDIT_ACTIONS = ['login'];
  window.GTG_AUDIT_ROLES = ['owner', 'admin'];
  window.GTG_AUDIT_SOURCE = async function (query) {
    if (query.action && query.action !== 'login') return { items: [], hasMore: false };
    if (query.role && !window.GTG_AUDIT_ROLES.includes(query.role)) return { items: [], hasMore: false };
    var client = await window.GTG_SUPABASE_READY;
    var page = Math.max(1, Number(query.page) || 1);
    var size = Math.min(100, Math.max(1, Number(query.pageSize) || 20));
    var request = client.from('gtg_sign_in_audit')
      .select('id,actor,role,email,signed_in_at')
      .in('role', window.GTG_AUDIT_ROLES)
      .order('signed_in_at', { ascending: false });
    if (query.role) request = request.eq('role', query.role);
    if (query.q) {
      var term = String(query.q).trim().replace(/[%_,()]/g, '');
      if (term) request = request.or('actor.ilike.%' + term + '%,email.ilike.%' + term + '%');
    }
    if (query.range && query.range !== 'all') {
      var days = query.range === '7d' ? 7 : query.range === '30d' ? 30 : 0;
      var since = new Date();
      if (days) since.setDate(since.getDate() - days);
      else since.setHours(0, 0, 0, 0);
      request = request.gte('signed_in_at', since.toISOString());
    }
    var start = (page - 1) * size;
    var result = await request.range(start, start + size);
    if (result.error) throw result.error;
    var rows = result.data || [];
    return {
      items: rows.slice(0, size).map(function (row) {
        return { id: row.id, timestamp: row.signed_in_at, actor: row.actor,
          role: row.role, action: 'login', details: row.email };
      }),
      hasMore: rows.length > size
    };
  };
})();
