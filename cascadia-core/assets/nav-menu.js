// Opens and closes the dropdown menus. Shared by every page.
(function () {
  var drops = Array.prototype.slice.call(document.querySelectorAll(".nav-drop"));

  function set(drop, open) {
    drop.classList.toggle("open", open);
    drop.querySelector(".nav-drop-btn").setAttribute("aria-expanded", String(open));
  }

  drops.forEach(function (drop) {
    var btn = drop.querySelector(".nav-drop-btn");
    btn.addEventListener("click", function () {
      var open = !drop.classList.contains("open");
      drops.forEach(function (d) {
        set(d, d === drop && open);
      });
    });
    drop.addEventListener("focusout", function (e) {
      // In the phone menu, closing here would move the next button out from under your finger.
      if (getComputedStyle(drop.querySelector(".nav-drop-menu")).position !== "absolute") return;
      if (e.relatedTarget && !drop.contains(e.relatedTarget)) set(drop, false);
    });
  });

  function closeAll(except) {
    drops.forEach(function (d) {
      if (!except || !d.contains(except)) set(d, false);
    });
  }
  document.addEventListener("click", function (e) {
    closeAll(e.target);
  });
  // Clicking inside an embedded tool does not reach this page, so watch for that too.
  window.addEventListener("blur", function () {
    closeAll();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    drops.forEach(function (d) {
      if (!d.classList.contains("open")) return;
      set(d, false);
      d.querySelector(".nav-drop-btn").focus();
    });
  });
})();
