// Releases before this change preinstalled the six bundled packages in every
// space. Flows written against that state start from the pre-1.0.2 module
// switches, which still migrate to those packages.
export const seedLegacyPlugins = (page) =>
  page.addInitScript(() => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      const value = get.call(this, key);
      if (
        value === null &&
        this === window.localStorage &&
        /^anypath\.v1\.(local|remote|space\..+)$/.test(key)
      ) {
        this.setItem(key, '{"off":[],"plugins":[]}');
        return '{"off":[],"plugins":[]}';
      }
      return value;
    };
  });
