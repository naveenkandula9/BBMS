import { expect, test } from "@playwright/test";

test("public shell, about, contact and not-found pages follow the selected language", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Blood Bank Management System" }),
  ).toBeVisible();
  const language = page.locator("header nav select");
  await language.selectOption("hi");
  await expect(
    page.getByRole("heading", { name: "रक्त बैंक प्रबंधन प्रणाली" }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "मुख्य नेविगेशन" }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  await page.goto("/about");
  await expect(
    page.getByRole("heading", { name: "बीबीएमएस के बारे में" }),
  ).toBeVisible();
  await page.locator("header nav select").selectOption("te");
  await expect(
    page.getByRole("heading", { name: "బీబీఎంఎస్ గురించి" }),
  ).toBeVisible();
  await page.goto("/contact");
  await expect(
    page.getByRole("heading", { name: "రక్త నిధిని సంప్రదించండి" }),
  ).toBeVisible();
  await page.goto("/a-nonexistent-page");
  await expect(page.getByRole("heading", { name: "పేజీ కనబడలేదు" })).toBeVisible();
  await page.locator("header nav select").selectOption("en");
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
});

test("registration validation and password controls follow the selected language", async ({
  page,
}) => {
  await page.goto("/register");
  await page.locator("header nav select").selectOption("hi");
  await expect(
    page.getByRole("meter", { name: "पासवर्ड लंबाई संकेतक" }),
  ).toBeVisible();
  await page.locator('form button[type="submit"]').click();
  await expect(page.getByText("सहमति आवश्यक है।")).toBeVisible();
  await expect(
    page.getByText("कम से कम 12 अक्षर इस्तेमाल करें।").first(),
  ).toBeVisible();
  await page.locator("header nav select").selectOption("te");
  await expect(
    page.getByRole("meter", { name: "పాస్‌వర్డ్ పొడవు సూచిక" }),
  ).toBeVisible();
  await expect(page.getByText("సమ్మతి అవసరం.")).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "te");
  await page.goto("/forgot-password");
  await expect(
    page.getByText("మీ నమోదిత ఈమెయిల్ చిరునామాకు లింక్ పంపుతాము."),
  ).toBeVisible();
});
