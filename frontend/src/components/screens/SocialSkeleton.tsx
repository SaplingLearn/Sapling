import React from "react";
import { SkeletonBlock as B } from "../SkeletonBlock";
import { FullHeightScreen } from "../FullHeightScreen";
import s from "./SocialSkeleton.module.css";

/** RoomChat's messages while the room's history loads. */
export function SocialMessagesSkeleton() {
  return (
    <div
      className={s.messagesSkeleton}
      data-testid="social-messages-skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading messages"
    >
      <Message />
      <Message short />
      <div className={`${s.message} ${s.self}`} aria-hidden>
        <B className={s.bubbleShort} />
      </div>
      <Message />
    </div>
  );
}

function Message({ short = false }: { short?: boolean }) {
  return (
    <div className={s.message} aria-hidden>
      <B className={s.avatar} />
      <div className={s.messageBody}>
        <B className={s.author} />
        <B className={short ? s.bubbleShort : s.bubble} />
      </div>
    </div>
  );
}

/** The room pane while the rooms load: header, messages, composer. */
export function SocialRoomPaneSkeleton() {
  return (
    <div className={s.pane} data-testid="social-room-skeleton" role="status" aria-busy="true" aria-label="Loading your rooms">
      <div className={s.paneHead} aria-hidden>
        <div className={s.roomTitle}>
          <B className={s.roomName} />
          <div className={s.roomMeta}>
            <B className={s.code} />
            <B className={s.members} />
          </div>
        </div>
        <B className={s.toggle} />
      </div>
      <div className={s.typing} />
      <div className={s.messages} aria-hidden>
        <Message />
        <Message short />
        <div className={`${s.message} ${s.self}`}>
          <B className={s.bubbleShort} />
        </div>
        <Message />
      </div>
      <div className={s.composer} aria-hidden>
        <B className={s.input} />
      </div>
    </div>
  );
}

/** FriendsPanel's rows while its list loads. */
function SocialFriendsSkeleton() {
  return (
    <div aria-hidden>
      {Array.from({ length: 2 }, (_, i) => (
        <div key={i} className={s.friend}>
          <B className={s.friendAvatar} />
          <B className={s.friendName} />
        </div>
      ))}
    </div>
  );
}

/** FriendsPanel while it loads: its "Friends" label over two rows. */
export function SocialFriendsLoading() {
  return (
    <div className={s.friends}>
      <div className={`label-micro ${s.friendsLabel}`}>Friends</div>
      <SocialFriendsSkeleton />
    </div>
  );
}

/** The aside's room list while it loads (its container pads it already). */
export function SocialRoomListSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div data-testid="social-rooms-skeleton" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={s.room}>
          <B className={s.roomRowName} />
          <B className={s.roomRowMeta} />
        </div>
      ))}
    </div>
  );
}

/** The whole screen before Social.tsx has run: room pane and aside. */
export function SocialLoading() {
  return (
    <FullHeightScreen direction="row">
      <SocialRoomPaneSkeleton />
      <aside className={s.aside} aria-hidden>
        <div className={s.asideHead}>
          <div className={`h-serif ${s.asideTitle}`}>Study Rooms</div>
          <div className={s.createJoin}>
            <B className={s.btn} />
            <B className={s.btn} />
          </div>
          <B className={s.btnFull} />
        </div>
        <SocialFriendsLoading />
        <div className={s.rooms}>
          <SocialRoomListSkeleton />
        </div>
      </aside>
    </FullHeightScreen>
  );
}
