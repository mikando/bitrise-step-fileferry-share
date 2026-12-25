import { Failure, run } from './upload.mjs';

async function main(env) {
  if (Number(process.versions.node.split('.')[0]) < 22)
    throw new Failure('FileFerry requires Node.js 22 or later.');
  const link = await run({
    FILEFERRY_TOKEN: env.upload_token,
    WORK_DIR: env.BITRISE_SOURCE_DIR || process.cwd(),
    DEPLOY_DIR: env.BITRISE_DEPLOY_DIR,
    FILE_PATH: env.file_path,
    KEEP_FOR_DAYS: env.keep_for_days,
    PASSWORD: env.download_password,
    DIRECT_DOWNLOAD: env.direct_download,
    LOGO_URL: env.logo_url
  });

  process.stdout.write(link);
}

main(process.env).catch(error => {
  console.error(error instanceof Failure ? error.message : 'FileFerry upload failed. Check artifact access and permissions.');
  process.exitCode = 1;
});
