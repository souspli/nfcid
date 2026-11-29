/**
 * The certificate-chain circuits setup.sh compiles: RSA-PSS with SHA-256 under a 4096-bit CSCA and
 * a 2048-bit or 3072-bit document signer (Canada, older and newer passports), for document-signer
 * certificate bodies of up to 1000 and up to 1200 bytes. package.ts picks by the passport's
 * certificate. Other algorithms or sizes:
 * add zkPassport's circuit names here.
 */
export const CHAIN = [
  { circuit: "sig_check_dsc_tbs_1000_rsa_pss_4096_sha256" },
  { circuit: "sig_check_id_data_tbs_1000_rsa_pss_2048_sha256" },
  { circuit: "sig_check_dsc_tbs_1200_rsa_pss_4096_sha256" },
  { circuit: "sig_check_id_data_tbs_1200_rsa_pss_3072_sha256" },
]
