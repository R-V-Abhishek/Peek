// Single source of truth for search engines.
// Each engine is reached by a top-level multipart form POST from the upload page,
// so the user's own browser session applies and no host permissions are needed.
//   field:    form field name carrying the image
//   encoding: "file" (binary file input) or "base64" (hidden text input, no data: prefix)
//   verified: upload endpoint confirmed to redirect to results (see README)
const GLANCE_ENGINES = Object.freeze({
  lens: {
    label: "Google Lens",
    action: () => `https://lens.google.com/v3/upload?ep=ccm&re=dcsp&s=4&st=${Date.now()}`,
    field: "encoded_image",
    encoding: "file",
    verified: true,
  },
  bing: {
    label: "Bing Visual Search",
    action: () => "https://www.bing.com/images/search?view=detailv2&iss=sbiupload&FORM=SBIHMP",
    field: "imageBin",
    encoding: "base64",
    verified: true,
  },
  yandex: {
    label: "Yandex Images",
    action: () => "https://yandex.com/images/search?rpt=imageview",
    field: "upfile",
    encoding: "file",
    verified: false,
  },
  tineye: {
    label: "TinEye",
    action: () => "https://tineye.com/search",
    field: "image",
    encoding: "file",
    verified: false,
  },
});

const GLANCE_DEFAULT_ENGINE = "lens";
