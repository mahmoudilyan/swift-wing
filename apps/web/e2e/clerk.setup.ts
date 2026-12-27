import { clerkSetup } from '@clerk/testing/playwright';
import { test as setup } from '@playwright/test';

setup('request a Clerk testing token', async () => {
  await clerkSetup();
});
