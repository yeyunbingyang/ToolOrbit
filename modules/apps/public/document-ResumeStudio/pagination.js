/* 以浏览器实测尺寸生成可直接打印的 A4 页面。 */
(() => {
  'use strict';

  function paginate(source, measure) {
    const pages = [];
    const grid = source.querySelector(':scope > .paper-grid');
    const single = source.querySelector(':scope > .paper-body');

    function newPage() {
      const paper = source.cloneNode(false);
      paper.removeAttribute('id');
      paper.removeAttribute('hidden');
      paper.removeAttribute('aria-hidden');
      paper.style.removeProperty('zoom');
      paper.classList.add('paged-paper');
      const content = document.createElement('div');
      content.className = 'page-content';
      paper.append(content);
      const slot = document.createElement('div');
      slot.className = 'page-paper-slot';
      const visual = document.createElement('div');
      visual.className = 'page-paper-visual';
      visual.append(paper);
      slot.append(visual);
      measure.append(slot);
      const page = {paper, slot, content, columns: new Map()};
      pages.push(page);
      return page;
    }

    function destination(page, column) {
      if (!column) return page.content;
      if (page.columns.has(column)) return page.columns.get(column);
      if (grid) {
        const columns = grid.cloneNode(false);
        for (const original of grid.children) {
          const copy = original.cloneNode(false);
          columns.append(copy);
          page.columns.set(original, copy);
        }
        page.content.append(columns);
      } else {
        const copy = column.cloneNode(false);
        page.content.append(copy);
        page.columns.set(column, copy);
      }
      return page.columns.get(column);
    }

    function fits(page) {
      const bottom = page.paper.getBoundingClientRect().bottom;
      const padding = parseFloat(getComputedStyle(page.paper).paddingBottom);
      return page.content.getBoundingClientRect().bottom <= bottom - padding - 0.5;
    }

    function ensurePage(index) {
      return pages[index] || newPage();
    }

    function flow(column, start) {
      let index = start;
      const copies = new WeakMap();
      const sectionsWithHeading = new WeakSet();

      function page() { return ensurePage(index); }
      function nextPage() { index++; }

      function insert(nodes, ancestors, heading, probe = false) {
        const current = page();
        const created = [];
        let parent = destination(current, column);
        for (const original of ancestors) {
          let entry = copies.get(original);
          if (entry?.page !== current) {
            const copy = original.cloneNode(false);
            if (original.matches('.paper-section') && sectionsWithHeading.has(original)) {
              copy.classList.add('page-section-continuation');
            }
            parent.append(copy);
            created.push({original, copy, previous: entry});
            entry = {page: current, copy};
            copies.set(original, entry);
          }
          parent = entry.copy;
        }
        const addHeading = heading && !sectionsWithHeading.has(heading);
        const copiesToAdd = addHeading ? [heading.firstElementChild.cloneNode(true), ...nodes] : nodes;
        parent.append(...copiesToAdd);
        const fitsPage = fits(current);
        if (fitsPage && !probe) {
          if (addHeading) sectionsWithHeading.add(heading);
          return true;
        }
        for (const node of copiesToAdd) node.remove();
        for (const {original, copy, previous} of created.reverse()) {
          if (previous) copies.set(original, previous);
          else copies.delete(original);
          copy.remove();
        }
        return fitsPage;
      }

      function occupied() {
        const current = page();
        return [...destination(current, column).children].length > 0 ||
          (column && [...current.content.children].some(node => !node.matches('.paper-body,.paper-grid')));
      }

      function splitText(element, ancestors, heading) {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        const boundaries = [[element, 0]];
        let node;
        while ((node = walker.nextNode())) {
          if (node.nodeName === 'BR') {
            const offset = [...node.parentNode.childNodes].indexOf(node) + 1;
            boundaries.push([node.parentNode, offset]);
          }
          if (node.nodeType !== Node.TEXT_NODE) continue;
          let offset = 0;
          for (const character of node.data) {
            offset += character.length;
            boundaries.push([node, offset]);
          }
        }
        boundaries.push([element, element.childNodes.length]);
        const last = boundaries.length - 1;
        let start = 0;
        while (start < last) {
          let low = start + 1;
          let high = last;
          let end = start;
          let accepted;
          while (low <= high) {
            const middle = Math.floor((low + high) / 2);
            const range = document.createRange();
            range.setStart(...boundaries[start]);
            range.setEnd(...boundaries[middle]);
            const fragment = element.cloneNode(false);
            let contents = range.cloneContents();
            let wrapper = range.commonAncestorContainer;
            if (wrapper.nodeType === Node.TEXT_NODE) wrapper = wrapper.parentElement;
            while (wrapper !== element) {
              const copy = wrapper.cloneNode(false);
              copy.append(contents);
              contents = copy;
              wrapper = wrapper.parentElement;
            }
            fragment.append(contents);
            if (start && element.matches('li')) fragment.classList.add('page-list-continuation');
            if (insert([fragment], ancestors, heading, true)) {
              accepted = fragment;
              end = middle;
              low = middle + 1;
            } else {
              high = middle - 1;
            }
          }
          if (end === start) {
            if (occupied()) {
              nextPage();
              continue;
            }
            throw new Error('当前样式无法在 A4 页面中容纳一行内容。');
          }
          insert([accepted], ancestors, heading);
          start = end;
          if (start < last) nextPage();
        }
      }

      function place(element, ancestors = [], heading = null) {
        const whole = element.cloneNode(true);
        if (insert([whole], ancestors, heading)) return;
        const entry = element.matches('.paper-entry,.paper-custom-item');
        const list = element.matches('ul,ol');
        if (!list && occupied()) {
          nextPage();
          if (insert([whole], ancestors, heading)) return;
          // 整条连空白页也放不下时，先用当前页的剩余空间。
          index--;
        }
        const structural = (entry || list) && element.children.length;
        if (structural) {
          for (const child of element.children) place(child, [...ancestors, element], heading);
        } else {
          splitText(element, ancestors, heading);
        }
      }

      return {place, section(section) {
        for (const entry of [...section.children].slice(1)) place(entry, [section], section);
      }};
    }

    newPage();
    // 抬头和简介与双栏共享第一页，各栏之后独立接续。
    const headerFlow = flow(null, 0);
    for (const element of source.children) {
      if (element !== grid && element !== single) headerFlow.place(element);
    }
    const start = pages.length - 1;
    for (const column of grid ? grid.children : single ? [single] : []) {
      const columnFlow = flow(column, start);
      for (const section of column.children) columnFlow.section(section);
    }
    return pages.filter(({content}) => content.querySelector('.paper-header, .paper-summary, .paper-section') || pages.length === 1)
      .map(({slot}) => slot);
  }

  window.ResumePagination = {paginate};
})();
