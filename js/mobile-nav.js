/* STE-LAB mobile navigation enhancements */
(() => {
  const nav = document.querySelector(".mobile-tabs");
  const menu = document.querySelector(".tools-menu");
  if (!nav) return;

  nav.addEventListener("click", (event) => {
    const button = event.target.closest(".mob-tab-btn");
    if (!button) return;
    const tab = button.dataset.tab;
    if (menu) menu.open = tab === "tools";
  });

  const search = document.getElementById("mobileLibrarySearch");
  if (search) {
    const applyFilter = () => {
      const query = search.value.trim().toLocaleLowerCase("fr");
      document.querySelectorAll("#libraryContainer .lib-item").forEach((item) => {
        item.hidden = query !== "" && !item.textContent.toLocaleLowerCase("fr").includes(query);
      });
      document.querySelectorAll("#libraryContainer .lib-group").forEach((group) => {
        const cards = group.querySelectorAll(".lib-item");
        group.hidden = cards.length > 0 && [...cards].every((card) => card.hidden);
      });
    };
    search.addEventListener("input", applyFilter);
    const observer = new MutationObserver(applyFilter);
    const library = document.getElementById("libraryContainer");
    if (library) observer.observe(library, { childList:true, subtree:true });
  }
})();
