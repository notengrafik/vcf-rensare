// Copy to vcf-config.js next to vcf-rensare.html and edit as desired.
// Missing/invalid settings use built-in defaults. All values are optional.
globalThis.VCF_CONFIG = {
  scores: {
    emailExact: 3,
    phoneExact: 3,
    nameExact: 3,
    nameSimilar: 2,
    nameSurnameInitial: 1.5,
    organizationExact: 1.5,
    organizationSimilar: 1
  },
  thresholds: {
    duplicate: 3,
    medium: 3.5,
    high: 5
  },
  similarity: {
    name: 0.87,
    organization: 0.87
  }
};
