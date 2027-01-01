// Understanding Regions page: scope demo, tag search and copy button.
(function () {
  var nodes = Array.prototype.slice.call(document.querySelectorAll(".scope-node"));
  var buttons = Array.prototype.slice.call(document.querySelectorAll(".scope-btn"));
  var result = document.getElementById("scope-result");

  function show(scope) {
    var hit = [];
    nodes.forEach(function (n) {
      var on = !scope || n.dataset.tags.split(" ").indexOf(scope) !== -1;
      n.classList.toggle("on", on);
      if (on) hit.push(n.querySelector("text").textContent);
    });
    buttons.forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.scope === scope));
    });
    var strong = document.createElement("strong");
    strong.textContent = hit.length === nodes.length ? "All " + nodes.length : hit.length + " of " + nodes.length;
    result.textContent = "";
    result.append(strong, " example repeaters would forward it" +
      (hit.length === nodes.length ? "." : ": " + hit.join(", ") + "."));
  }
  buttons.forEach(function (b) {
    b.addEventListener("click", function () { show(b.dataset.scope); });
  });
  show("sea");

  var search = document.getElementById("tag-search");
  var status = document.getElementById("tag-status");
  var groups = Array.prototype.slice.call(document.querySelectorAll(".tag-group"));
  search.addEventListener("input", function () {
    var q = search.value.trim().toLowerCase();
    var total = 0;
    groups.forEach(function (g) {
      var found = 0;
      g.querySelectorAll("tbody tr").forEach(function (row) {
        var text = (row.cells[0].textContent + " " + row.cells[1].textContent).toLowerCase();
        var match = !q || text.indexOf(q) !== -1;
        row.hidden = !match;
        if (match) found++;
      });
      g.querySelector(".tag-count").textContent = found;
      g.hidden = found === 0;
      g.open = Boolean(q) && found > 0;
      total += found;
    });
    status.textContent = !q ? "" : total
      ? total + (total === 1 ? " match" : " matches")
      : "No match. Try a bigger city nearby, or use the Region Config tool.";
  });

  var copy = document.getElementById("copy-cmds");
  copy.addEventListener("click", function () {
    navigator.clipboard.writeText(document.getElementById("region-cmds").textContent).then(function () {
      copy.textContent = "Copied";
    }, function () {
      copy.textContent = "Select and copy";
    }).then(function () {
      setTimeout(function () { copy.textContent = "Copy example"; }, 2000);
    });
  });
})();
