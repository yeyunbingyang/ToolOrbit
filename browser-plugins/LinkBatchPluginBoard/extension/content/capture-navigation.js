// 从当前主文档读取静态目录结构。链接正文与目录地址分别保存。
(() => {
  const regionSelector = 'nav,[role="navigation"],aside,[class*="sidebar"],[id*="sidebar"],' +
    '[class*="side-nav"],[id*="side-nav"],[class*="sidenav"],[id*="sidenav"],.navbar,.top-nav,.nav-links';
  const tokens = node => [...node.classList, node.id];
  const sidebar = node => node.localName === 'aside' || tokens(node).some(value => {
    if (/(?:^|[-_])(?:has|no|is|hide|show|with|without)[-_](?:sidebar|side-nav|sidenav)$/.test(value)) return false;
    return /(?:^|[-_])(?:sidebar|side-nav|sidenav)$/.test(value) || /^(?:sidebar|side-nav)[-_](?:links|menu|nav)$/.test(value);
  });
  const canonical = url => {
    const address = new URL(url);
    address.hash = '';
    for (const name of [...address.searchParams.keys()]) {
      if (/^(utm_.+|gclid|fbclid|msclkid)$/i.test(name)) address.searchParams.delete(name);
    }
    return address;
  };
  const label = node => (node.getAttribute('aria-label')?.trim() ||
    Array.from(node.childNodes, child => child.nodeType === Node.TEXT_NODE ? child.textContent :
      child instanceof Element && !child.matches('ul,ol,nav,svg,style,script,[hidden],[aria-hidden="true"]') ? label(child) : '').join(''))
    .replace(/\s+/g, ' ').trim().slice(0, 250);

  globalThis.toolOrbitReadDirectory = () => {
    const current = canonical(location.href);
    const external = new Set();
    function link(node) {
      const raw = node.getAttribute('href')?.trim();
      if (!raw) return;
      try {
        const url = new URL(raw, raw.startsWith('#') ? location.href : node.baseURI);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
        const address = canonical(url.href);
        if (address.origin !== current.origin) {
          external.add(address.href);
          return { label: label(node) || address.hostname, external: true };
        }
        const target = address.href + url.hash;
        if (target.length > 2048) return;
        return { label: label(node) || address.pathname, target,
          ...(url.hash && address.href === current.href ? { section: true } : {}) };
      } catch { /* 无效地址不纳入目录。 */ }
    }
    function items(parent, skip) {
      return Array.from(parent.children).flatMap(child => {
        if (child === skip) return [];
        const direct = child.matches('a[href]') && link(child);
        if (direct) return [{ ...direct, children: [] }];
        if (child.localName === 'li' && Array.from(child.children).some(node => node.matches('ul,ol'))) {
          const leading = Array.from(child.children).find(node => node.matches('a[href]'));
          const entry = leading && link(leading);
          if (entry) return [{ ...entry, children: items(child, leading) }];
        }
        const heading = child.matches('li,section,details,div') && Array.from(child.children).find(node =>
          node.matches('summary,h2,h3,h4') || tokens(node).some(value => /(?:heading|group-title|dropdown-title|category-label)/i.test(value)));
        const name = heading && label(heading);
        if (!name) return items(child);
        const children = items(child, heading);
        const headings = items(heading);
        if (!children.length) return headings;
        const lead = headings.find(item => item.target);
        return [{ ...lead, label: name, children }];
      });
    }
    const primary = [];
    const secondary = [];
    const covered = new Set();
    const signatures = new Set();
    for (const region of document.querySelectorAll(regionSelector)) {
      if (region.closest('footer') || [...covered].some(parent => parent.contains(region))) continue;
      const side = sidebar(region);
      const semantic = region.matches('nav,[role="navigation"]');
      if (!side && !semantic && (!region.matches('.navbar,.top-nav,.nav-links') || region.querySelector('nav,[role="navigation"]'))) continue;
      if (!side && region.closest('main,article')) continue;
      const chapters = side && Array.from(region.children).find(child => child.matches('ul,ol'));
      const rows = items(chapters || region);
      if (!rows.length) continue;
      covered.add(region);
      const signature = JSON.stringify([side, rows]);
      if (signatures.has(signature)) continue;
      signatures.add(signature);
      (side ? primary : secondary).push(...rows);
    }
    const targets = new Map();
    let count = 0;
    let truncated = false;
    function limit(rows, depth = 1) {
      const result = [];
      for (const row of rows) {
        if (count >= 2000 || depth > 12) { truncated = true; break; }
        count++;
        if (row.target && !row.section) {
          const address = canonical(row.target);
          if (!targets.has(address.href)) targets.set(address.href, row.label);
        }
        result.push({ ...row, children: limit(row.children, depth + 1) });
      }
      return result;
    }
    const tree = { primary: limit(primary), secondary: limit(secondary) };
    return { navigation: count ? tree : undefined, targets, external: external.size, truncated };
  };
})();

