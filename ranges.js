(function (root) {
  'use strict';

  function effective(entries, term, week) {
    let found = null;
    for (const entry of entries) {
      if (entry.term === term && entry.start <= week && (!found || entry.start > found.start)) found = entry;
    }
    return found;
  }

  function changes(previous, next) {
    const ids = profile => new Map((profile?.rooms || []).map(r =>
      [root.DORM_INPUT.key(r.building, r.room), r.building + '－' + r.room]));
    const before = ids(previous), after = ids(next);
    const difference = (left, right) => [...left].filter(([id]) => !right.has(id)).map(([, label]) => label)
      .sort((a,b) => a.localeCompare(b, 'zh-CN', {numeric: true}));
    return { added: difference(after, before), removed: difference(before, after) };
  }

  // v1.1 recorded a single active scope without term or start dates. Keep its storage id
  // (including past notes) and never infer dates for older, inactive profiles.
  function restore(saved, defaultTerm) {
    const entries = (Array.isArray(saved?.entries) ? saved.entries : []).filter(e => e?.id && e.profile?.version === 1
      && e.profile.rooms?.length && Array.isArray(e.profile.members)).map(e => ({...e}));
    const active = entries.find(e => e.id === saved.activeId);
    if (active && !active.term) Object.assign(active, {term: defaultTerm, start: 1, legacy: true});
    return { entries, activeId: active?.id || '' };
  }

  root.DORM_RANGES = { effective, changes, restore };
})(globalThis);
