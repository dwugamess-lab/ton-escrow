// Terms & Privacy screen. Plain words, and only what is true of this build:
// no server, no accounts, no analytics. Keep it in step with the code: if the app
// starts storing or sending anything new, say so here and change UPDATED.
// The deal chat (item 24) is the one exception: when it is switched on (VITE_CHAT_API),
// this page describes its server and what it keeps.
import { BETA_CAP_TEXT, BOT_USERNAME, NETWORK, APP_NAME, CHAT_API, E2EE_ON } from '../config';

const CHAT = !!CHAT_API;
const UPDATED = '16 December 2026';
/** Keep in step with ARCHIVE_DAYS and RETENTION_DAYS in chat-server/wrangler.toml. */
const CHAT_ARCHIVE_DAYS = 30;
const CHAT_KEEP_DAYS = 365;
const CHAT_REPORT_DAYS = 180;
const REPO = 'https://github.com/dwugamess-lab/ton-escrow';
const REPORT_URL = `${REPO}/security/advisories/new`;
const ISSUES_URL = `${REPO}/issues`;
const REVIEW_URL = `${REPO}/blob/main/docs/SECURITY_REVIEW.md`;
const HOST = NETWORK === 'mainnet' ? 'Cloudflare Pages' : 'GitHub Pages';

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
    return (
        <section className="tsec" aria-labelledby={id}>
            <h3 id={id} className="h3">{title}</h3>
            {children}
        </section>
    );
}

export function TermsPage({ onBack }: { onBack: () => void }) {
    const bot = '@' + (BOT_USERNAME || 'TwinsealBot');
    return (
        <article className="stack terms">
            <div className="bar"><button className="back" aria-label="Back" onClick={onBack}>‹</button>Terms &amp; Privacy</div>
            <div className="small muted">Last updated {UPDATED}</div>

            <div className="card stack tight">
                <b>The short version</b>
                <ul className="tlist">
                    <li>{APP_NAME} never holds your item or your GRAM. Each trade is its own smart contract.</li>
                    {CHAT
                        ? <li>We have no accounts and no tracking. We store only what you choose to use: the optional deal chat (who is in each chat and the messages) and, if you turn them on, new-listing alerts and the daily sales recap (your Telegram ID and your choices). See 5.</li>
                        : <li>We have no accounts, no database and no tracking. We store nothing about you.</li>}
                    <li>Everything you do on the blockchain is public and permanent.</li>
                    <li>This is a beta that has <b>not been professionally audited</b>. Use small amounts.</li>
                </ul>
            </div>

            <Section id="t-custody" title="1. We never hold your assets">
                <p>Every listing, offer and private deal is a separate smart contract on the TON blockchain. It either swaps the item and the GRAM in one step, or gives both back. {APP_NAME} has no wallet that your item or GRAM passes through.</p>
                <p>The registry that creates these contracts belongs to a wallet that needs 2 of 3 signatures. It can only:</p>
                <ul className="tlist">
                    <li>pause new trades (open trades stay safe and can still be cancelled);</li>
                    <li>set the most a single trade may be worth;</li>
                    <li>change the fee for <b>new</b> trades, never above 3% (a trade keeps the fee it started with);</li>
                    <li>set the fee and creator royalty for each collection, for new trades (royalty never above 10%);</li>
                    <li>return an item someone sent by mistake that no trade owes anyone.</li>
                </ul>
                <p>It cannot take, move or freeze an item or GRAM that a trade holds. Nobody, including us, can undo a transaction once it is on the blockchain.</p>
                <p>When an offer or deal passes its deadline, either side can get their part back from <b>My trades</b>. You may need to tap the button yourself, or our helper bot does it for you, which can take a few hours.</p>
            </Section>

            <Section id="t-beta" title="2. Beta limits">
                <div className="card table">
                    <div className="trow"><span>Most per trade</span><b>{BETA_CAP_TEXT}</b></div>
                    <div className="trow"><span>Smallest price</span><b>0.1 GRAM</b></div>
                    <div className="trow"><span>{APP_NAME} fee</span><b>0% during the beta</b></div>
                    <div className="trow"><span>Network gas</span><b>Paid by you, unused part refunded</b></div>
                </div>
                <p className="small muted2">Fees after the beta are not decided yet. Any new fee applies only to trades started after the change, and is shown before you sign.</p>
            </Section>

            <Section id="t-risk" title="3. Risks you should know">
                <ul className="tlist">
                    <li><b>No professional audit yet.</b> The contracts{CHAT ? ' and the deal chat server' : ''} were checked with automated tests, security scanners and several AI-assisted reviews (<a href={REVIEW_URL} target="_blank" rel="noreferrer">security summary</a>). That lowers the risk; it does not remove it. A bug could still lose funds.</li>
                    <li><b>Blockchain transactions are final.</b> Before you sign, check the item, the amount and the full address in your wallet.</li>
                    <li><b>Scams.</b> Only use {bot}. We never message you first and never ask for your recovery words. Fake bots and look-alike addresses are common.</li>
                    <li><b>Outside services.</b> Telegram controls usernames, numbers and gifts and may change how they work. TON DNS controls .ton domains: a domain must be renewed once a year by its owner, or anyone can start an auction for it. A listing can't renew it for you: cancel and list it again in time (My trades reminds you from 90 days before). The TON network, your wallet app or the data service the app reads from can be slow or down for a while.</li>
                    <li><b>Prices.</b> We do not value items or promise you can resell them.</li>
                </ul>
            </Section>

            <Section id="t-you" title="4. Your part">
                <ul className="tlist">
                    <li>Keep your wallet and recovery words safe. Only you can sign for your wallet.</li>
                    <li>Trade only items you own, and follow the laws and tax rules where you live.</li>
                    <li>{APP_NAME} is free software whose code anyone can read. It is provided as it is, without any promise that it is error-free or always available. You use it at your own risk.</li>
                </ul>
            </Section>

            <Section id="t-privacy" title="5. Privacy: what is (and is not) stored">
                {CHAT
                    ? <p><b>Apart from the deal chat and the alerts below (only if you use them), {APP_NAME} stores nothing about you.</b> There is no sign-up, no cookies and no analytics. The app's security settings block outside scripts, so no tracker can run in it.</p>
                    : <p><b>{APP_NAME} stores nothing about you.</b> There is no sign-up, no server of ours, no database, no cookies and no analytics. The app's security settings block outside scripts, so no tracker can run in it.</p>}
                {CHAT && <>
                    <p id="t-chat"><b>Deal chat (only if you use it).</b> Chat lets the buyer and seller of one item talk inside {APP_NAME}. It runs on our chat server at Cloudflare (Workers and D1 database). When you use it, the server stores:</p>
                    <ul className="tlist">
                        <li>your Telegram user ID, and the wallet address you linked by signing a one-time code in your wallet (no transaction, no cost);</li>
                        <li>each chat: the item, the seller's and buyer's wallet addresses and times;</li>
                        <li>your messages, what you have read, who you blocked, reports you sent, and whether you want message alerts;</li>
                        <li>if someone blocks you: that block, with your wallet and your Telegram user ID, so it still holds if you switch wallets;</li>
                        <li>short-lived counters that limit spam (deleted within 2 days), and short-lived notes: whether a seller still holds the item (deleted within a day) and requests to move a wallet to another Telegram account (deleted within 8 days).</li>
                    </ul>
                    <p>To check it is you, the app sends Telegram's signed login data (your Telegram user ID, name and username) to the chat server, but only once you use chat. While chat is still being tested, the app also sends it when it opens, to ask whether you are a tester; nothing is saved for people who are not. The server keeps only the ID, and its request logs are switched off.</p>
                    <p>If a wallet is already used for chat by another Telegram account, it moves to a new account only after 24 hours, and the first account is told by our bot and can stop it. This protects you if someone tricks your wallet into signing on a look-alike site.</p>
                    <p><b>In the app, only you and the other party can see a chat</b> (our server can technically read it, see below). The other person sees your wallet address, never your Telegram name, username or ID. But a wallet address is public: anyone can look up what it holds, and a Telegram username, a +888 number, a .ton name or a gift whose public page says "Gifted by" can point to you. The app warns you when it finds one; for more privacy, chat from a separate wallet. {E2EE_ON
                        ? <>Messages are not end-to-end encrypted until both of you turn on locked chat (below): until then they are encrypted on our server with our key, so our server can technically access them. We only look at a chat when someone reports it, or if the law requires it.</>
                        : <><b>It is not end-to-end encrypted:</b> messages are encrypted on our server with our key, so our server can technically access them. We only look at a chat when someone reports it, or if the law requires it.</>} Never share your recovery words in chat.</p>
                    {E2EE_ON && <p id="t-locked"><b>Locked chat (end-to-end encrypted).</b> You turn it on in a chat with your wallet (a signature, no cost). Each of your devices then makes its own keys, and new messages are sealed on your device so that only your devices and the other person's devices can open them; our server cannot read them. It is not independently audited yet. The server stores, so the app can work: the sealed messages and who sent them to whom and when; a public key list for each wallet (device public keys, device names sealed so only your devices can read them (everyone else sees "Phone" or "Computer"), dates, and your wallet's approvals); short-lived device-pairing requests (10 minutes); and a daily summary of all key lists whose fingerprint is posted on the blockchain so anyone can check it. Removing a device is a small public transaction (0.01 GRAM) from your wallet, visible on the blockchain. If you turn on the optional backup code, a sealed copy of your keys is kept in Telegram's own cloud storage for this bot; neither we nor Telegram can open it without your code. Your devices keep the keys to your whole history on purpose, so a chat can serve as evidence in a dispute: if you report a chat, the messages you choose are shown to us with their senders' signatures. Older messages from before locked chat are moved: each person who has turned on locked chat gets a sealed copy, then the readable copy is deleted from our server; until that happens the chat shows the date.</p>}
                    <p><b>How long we keep it:</b> a chat with no new message for {CHAT_ARCHIVE_DAYS} days is archived: it moves out of your chat list into Archived, and both of you can still read it. A chat and its messages are deleted automatically one year ({CHAT_KEEP_DAYS} days) after its last message. A chat someone reported is kept until we have handled the report, at most {CHAT_REPORT_DAYS} days after the report; after that the same rule applies. The link between your Telegram user ID and your wallet is deleted once it is more than a year old and none of your chats are left. A block is deleted once it is more than a year old and the wallet that made it is no longer linked.</p>
                    <p><b>Message alerts:</b> {bot} can send you a short note when someone writes to you. It never contains the message itself. Turn alerts off any time under Chats.</p>
                    <p id="t-listing-alerts"><b>New-listing alerts (off unless you turn them on):</b> under Market → Alerts you can ask {bot} to send you a short list of new listings every 4, 8 or 12 hours or once a day. The server then keeps your Telegram user ID, the kinds of items and max price you chose, how often, and when you were last sent a list. No wallet is needed. Turning alerts off in the app, with Stop alerts in any alert or by sending /stop deletes all of it at once. If you block the bot instead, it is deleted the next time the bot tries to send you a list (no list is sent when nothing new matches, so this can take longer). Alerts list items as they were listed; some may have sold already. They are not advice to buy: always check the item in the app before you pay.</p>
                    <p><b>Daily sales recap (off unless you turn it on):</b> in the same place you can ask {bot} for a once-a-day list of items sold on Twinseal, with prices. It never shows who bought or sold. The server keeps your Telegram user ID and when you were last sent a recap; turning it off deletes both (if you block the bot instead, they are deleted the next time it tries to send you a recap). To build the recap, the server notes Twinseal trades from the public blockchain (item, price, when it sold) and deletes them a week after they close. For the public count of completed trades, it also keeps one line per completed trade for good: the trade contract, its kind and its price. It holds no wallet address and no Telegram ID; the trade itself is public on the blockchain, where anyone can see its wallets.</p>
                    <p className="small muted2">Chat can never move GRAM or items, and nothing said in chat changes a trade. Prices and trades only count once they are on the blockchain and you sign in your wallet.</p>
                </>}
                <p><b>On your own device</b>, the app keeps {CHAT ? 'a few' : 'two'} small settings in your browser storage: that you have seen the beta notice, and how you like the item list shown{CHAT ? ', and, if you use chat, that you have seen the chat notice and confirmed a wallet for chat on this device, whether you closed the wallet privacy note, and whether you turned on new-listing alerts' : ''}, plus a copy of the public market list so it opens faster. Clearing the app's data removes them.</p>
                <p id="t-website"><b>Our website</b> (twinseal.app) has no scripts, no cookies and no trackers. To know roughly how many people visit, our server at Cloudflare adds each visit to the home page to a daily total. To count different visitors, it makes a one-day code from your IP address and browser name mixed with a random value that changes every day. Your IP address and browser name are not stored, and the codes are deleted the next day. We keep only the daily totals, and only we see them. The website's free .ton check (twinseal.app/check) sends the name or address you type from our server to toncenter.com to read the blockchain, not from your device. We don't log what anyone checks, only how many checks are run each day; Cloudflare keeps each answer page for 5 minutes so a repeat check is fast.</p>
                <p><b>On the blockchain</b>, which is public and permanent: your wallet address, the items you trade, the prices and the times. Anyone can see these, and nobody can delete them. {CHAT ? 'Apart from the deal chat (only if you use it, see above), we do not link wallet addresses to Telegram accounts.' : 'We do not link wallet addresses to Telegram accounts.'}</p>
                <p><b>Services the app talks to</b>, each with its own privacy policy:</p>
                <ul className="tlist">
                    <li>Telegram, which opens the app. {CHAT ? 'Apart from the deal chat and the alerts (see above), the app does not send your Telegram name or ID anywhere.' : 'The app does not send your Telegram name or ID anywhere.'}</li>
                    <li>Your wallet app, through TON Connect, to show what you are asked to sign.</li>
                    <li>toncenter.com, which the app asks for blockchain data, including your wallet's items once you connect.</li>
                    <li>{HOST}, which hosts the app. Like any website host, it may keep standard access logs.</li>
                    <li>tonviewer.com, only if you tap a link to it.</li>
                    {CHAT && <li>Cloudflare, which runs the chat server, and Telegram, which delivers message alerts.</li>}
                </ul>
                <p className="small muted2">These services can see your internet address (IP), as any website can.</p>
            </Section>

            <Section id="t-bugs" title="6. Report a bug">
                <p><b>Security problem</b> (anything that could lose or lock someone's item or GRAM): please report it privately with GitHub's <a href={REPORT_URL} target="_blank" rel="noreferrer">"Report a vulnerability"</a> form (needs a free GitHub account). Please do not post it in public, and do not test it on other people's trades.</p>
                <p><b>Anything else</b> (a wrong word, a screen that looks broken): open a <a href={ISSUES_URL} target="_blank" rel="noreferrer">GitHub issue</a>.</p>
                <p className="small muted2">Never include your recovery words in a report. We will never ask for them.</p>
            </Section>

            <Section id="t-changes" title="7. Changes">
                <p>We may update this page as {APP_NAME} grows. The date at the top shows the latest version. Fees and limits are always shown in the app before you sign.</p>
            </Section>

            <button className="btn" onClick={onBack}>Back</button>
        </article>
    );
}

/** Small links under each main screen. */
export function Footer({ onTerms, onSafety }: { onTerms: () => void; onSafety?: () => void }) {
    return (
        <footer className="footer small">
            <button className="link" onClick={onTerms}>Terms &amp; Privacy</button>
            {onSafety && <><span aria-hidden="true">·</span><button className="link" onClick={onSafety}>Beta &amp; safety</button></>}
        </footer>
    );
}
