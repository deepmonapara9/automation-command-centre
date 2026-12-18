export const THEME_KEY = "other-theme";

/** Runs before the first paint so the page never flashes the wrong theme. */
export const THEME_INIT_SCRIPT = `(function(){try{var v=localStorage.getItem("${THEME_KEY}");var d=v==="dark"||(v!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);if(d)document.documentElement.classList.add("dark")}catch(e){}})()`;
