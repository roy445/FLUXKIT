// Shared install-prompt plumbing.
// Problem: Chrome can fire `beforeinstallprompt` BEFORE React hydrates,
// so a listener mounted in a component would miss the event and the
// install button would never appear on that visit. Fix: a tiny inline
// script (layout, beforeInteractive) captures the event onto `window`
// the moment it fires; InstallButton reads the stashed event on mount.
export const INSTALL_PROMPT_WINDOW_KEY = "__fluxkitInstallPrompt";

export const INSTALL_PROMPT_CAPTURE_SCRIPT = `window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.${INSTALL_PROMPT_WINDOW_KEY}=e;});`;
