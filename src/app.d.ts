declare global {
	namespace App {
		interface Locals {
			/** Google account that passed Cloudflare Access */
			email: string;
		}
	}
}

export {};
