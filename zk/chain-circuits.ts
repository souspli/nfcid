/**
 * Certificate-chain circuits setup.sh compiles ahead of time: the ones Canadian passports use
 * (RSA-PSS with SHA-256, a 4096-bit CSCA, a 2048-bit or 3072-bit document signer). package.ts
 * works the names out from the passport and compiles any other the first time it is needed, so
 * this list only saves that wait.
 */
export const CHAIN = [
  { circuit: "sig_check_dsc_tbs_1000_rsa_pss_4096_sha256" },
  { circuit: "sig_check_id_data_tbs_1000_rsa_pss_2048_sha256" },
  { circuit: "sig_check_dsc_tbs_1200_rsa_pss_4096_sha256" },
  { circuit: "sig_check_id_data_tbs_1200_rsa_pss_3072_sha256" },
]
