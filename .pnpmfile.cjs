// passkey-kit (and the packages it builds on) need @stellar/stellar-sdk 16 (its XDR API changed in 17), while the app uses 17.
// They list the SDK as a dependency AND a peer, and pnpm would resolve the peer to the app's 17. Dropping the peer makes them keep
// their own 16.x copy. Objects cross the boundary only as base64 XDR strings (see src/chain/stellar/passkey).
const OWN_SDK = new Set(["passkey-kit", "passkey-kit-sdk", "sac-sdk"]);
module.exports = {
  hooks: {
    readPackage(pkg) {
      if (OWN_SDK.has(pkg.name) && pkg.peerDependencies) {
        delete pkg.peerDependencies["@stellar/stellar-sdk"];
        pkg.dependencies = { ...pkg.dependencies, "@stellar/stellar-sdk": "16.4.1" };
      }
      return pkg;
    },
  },
};
