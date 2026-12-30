// SPDX-FileCopyrightText: 2026 The Inkdex maintainers
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  closureSelector,
  Form,
  Section,
  SelectRow,
  ToggleRow,
  WebViewRow,
  type FormSectionElement,
} from "@paperback/types";

import { DOMAIN, IMAGE_QUALITIES } from "../models";
import { cookieStorageInterceptor } from "../network";

export function getImageQuality(): string {
  return (Application.getState("allmanga-image-quality") as string | undefined) ?? "original";
}

export function setImageQuality(value: string): void {
  Application.setState(value, "allmanga-image-quality");
}

export function getShowAdult(): boolean {
  return (Application.getState("allmanga-show-adult") as boolean | undefined) ?? false;
}

export function setShowAdult(value: boolean): void {
  Application.setState(value, "allmanga-show-adult");
}

export class SettingsForm extends Form {
  override getSections(): FormSectionElement<unknown>[] {
    return [
      Section(
        { id: "images", footer: "Wp quality servers can be slower and may occasionally fail." },
        [
          SelectRow("imageQuality", {
            title: "Image Quality",
            layout: "list",
            value: [getImageQuality()],
            items: IMAGE_QUALITIES,
            minItemCount: 1,
            maxItemCount: 1,
            onValueChange: closureSelector(this, "imageQuality", async (value) => {
              setImageQuality(value[0] ?? "original");
              this.reloadForm();
            }),
          }),
        ],
      ),
      Section(
        {
          id: "content",
          footer: "Show adult/NSFW titles across discover and search. Off by default.",
        },
        [
          ToggleRow("showAdult", {
            title: "Show Adult Content",
            value: getShowAdult(),
            onValueChange: closureSelector(this, "showAdult", async (value) => {
              setShowAdult(value);
              this.reloadForm();
            }),
          }),
        ],
      ),
      Section(
        {
          id: "humanCheck",
          footer:
            "If chapters ask for a human check, open any chapter here and pass the check. Close the page once the chapter shows, then try again.",
        },
        [
          WebViewRow("humanCheck", {
            title: "Pass Human Check",
            request: { url: `${DOMAIN}/manga`, method: "GET" },
            onComplete: closureSelector(this, "humanCheckComplete", async (cookies) => {
              for (const cookie of cookies) cookieStorageInterceptor.setCookie(cookie);
            }),
            onCancel: closureSelector(this, "humanCheckCancel", async () => {}),
          }),
        ],
      ),
    ];
  }
}
