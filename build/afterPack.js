// Pone icono y nombre al .exe sin necesitar Wine (signAndEditExecutable está desactivado).
const fs = require('fs');
const path = require('path');

exports.default = async ({ appOutDir, packager }) => {
  if (packager.platform.name !== 'windows') return;
  const { NtExecutable, NtExecutableResource, Resource, Data } = await import('resedit');
  const info = packager.appInfo;
  const exePath = path.join(appOutDir, `${info.productFilename}.exe`);
  const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = NtExecutableResource.from(exe);
  const icon = Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'icon.ico')));
  for (const group of Resource.IconGroupEntry.fromEntries(res.entries)) {
    Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, icon.icons.map((i) => i.data));
  }
  const [version] = Resource.VersionInfo.fromEntries(res.entries);
  const [major, minor, patch] = info.version.split('.').map(Number);
  version.setFileVersion(major, minor, patch, 0);
  version.setProductVersion(major, minor, patch, 0);
  for (const lang of version.getAllLanguagesForStringValues()) {
    version.setStringValues(lang, {
      ProductName: info.productName, FileDescription: info.productName, CompanyName: '', LegalCopyright: '',
      InternalName: info.productName, OriginalFilename: `${info.productFilename}.exe`,
    });
  }
  version.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
};
