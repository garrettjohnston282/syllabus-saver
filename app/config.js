// Syllabus Saver settings. Fill these in as each account gets approved.
// Empty values are fine: links still work, they just don't earn a commission yet.
window.SS_CONFIG = {
  // The address of your Cloudflare helper, e.g. "https://syllabus-saver.yourname.workers.dev"
  workerUrl: "https://syllabus-saver.garrettjohnston282.workers.dev",

  // Also search the wider web for prices at other stores. Costs about 3 to 8 cents a book, up to DEEP_DAILY_USD a day (worker/wrangler.toml).
  deepSearch: true,

  // Amazon Associates tracking ID, e.g. "syllabussaver-20"
  amazonTag: "",

  // eBay Partner Network campaign ID (a long number)
  ebayCampaignId: "",

  // For stores you join through an affiliate network (Awin, Impact, CJ...), paste the
  // network's deep-link format here with {url} where the store link goes. Example for Awin:
  // "https://www.awin1.com/cread.php?awinmid=12345&awinaffid=67890&ued={url}"
  wrap: {
    abebooks: "",
    thriftbooks: "",
    ecampus: ""
  }
};
