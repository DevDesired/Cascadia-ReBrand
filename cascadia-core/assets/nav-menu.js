// Opens and closes the Regions menu. Shared by every page.
(function () {
  var drop = document.querySelector(".nav-drop");
  if (!drop) return;
  var btn = drop.querySelector(".nav-drop-btn");

  function set(open) {
    drop.classList.toggle("open", open);
    btn.setAttribute("aria-expanded", String(open));
  }

  btn.addEventListener("click", function () {
    set(!drop.classList.contains("open"));
  });
  document.addEventListener("click", function (e) {
    if (!drop.contains(e.target)) set(false);
  });
  drop.addEventListener("focusout", function (e) {
    if (e.relatedTarget && !drop.contains(e.relatedTarget)) set(false);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && drop.classList.contains("open")) {
      set(false);
      btn.focus();
    }
  });
})();
