import { useEffect } from "react";
import "../styles/userList.css";
import { useSelector } from "react-redux";
import { createNewChat } from "../../apiCalls/chat";
import { useDispatch } from "react-redux";
import { hideLoader, showLoader } from "../../../redux/loaderSlice";
import store from "./../../../redux/store";
import { setAllCurrentChats, setSelectedChats } from "../../../redux/userSlice";
import moment from "moment";
import toast from "react-hot-toast";

const UserList = ({ searchKey, socket, onlineUsers }) => {
  const dispatch = useDispatch();
  const {
    allUsers,
    allCurrentChats,
    user: currentUser,
    selectedChats,
  } = useSelector((state) => state.userReducer);
  const startNewChat = async (searchedUserId) => {
    try {
      dispatch(showLoader());
      const response = await createNewChat([currentUser._id, searchedUserId]);
      dispatch(hideLoader());

      if (response.success) {
        toast.success(response.message);
        const newChat = response.data;
        const updatedChat = [...allCurrentChats, newChat];
        dispatch(setAllCurrentChats(updatedChat));
        sessionStorage.setItem("selectedChatId", newChat._id);
        dispatch(setSelectedChats(newChat));
      }
    } catch (error) {
      dispatch(hideLoader());
      toast.error(error.message || 'Something went wrong');
      
    }
  };

  const openChat = (selectedUserId) => {
    const chat = allCurrentChats.find(
      (chat) =>
        chat.members.map((m) => m._id).includes(currentUser._id) &&
        chat.members.map((m) => m._id).includes(selectedUserId),
    );

    if (chat) {
      sessionStorage.setItem("selectedChatId", chat._id);
      dispatch(setSelectedChats(chat));
    }
  };

  const isSelectedChat = (user) => {
    if (selectedChats) {
      return selectedChats.members.map((m) => m._id).includes(user._id);
    }
    return false;
  };

  const getLastMessage = (userId) => {
    const chat = allCurrentChats.find((chat) =>
      chat.members.map((m) => m._id).includes(userId),
    );

    if (!chat || !chat?.lastMessage) {
      return "";
    } else {
      const senderId =
        chat.lastMessage.sender?._id ?? chat.lastMessage.sender;
      const prefix =
        String(senderId) === String(currentUser?._id) ? "You: " : "";
      if (chat.lastMessage.image) {
        return `${prefix}Image`;
      }
      return `${prefix} ${chat?.lastMessage?.text || ""}`;
    }
  };

  const getLastMessageTimeStamp = (userId) => {
    const chat = allCurrentChats.find((chat) =>
      chat.members.map((m) => m._id).includes(userId),
    );

    if (!chat || !chat?.lastMessage) {
      return "";
    } else {
      return moment(chat?.lastMessage?.createdAt).format("hh:mm A");
    }
  };

  const getFullName = (user) => {
    const fName =
      user?.firstname?.at(0).toUpperCase() +
      user?.firstname?.slice(1).toLowerCase();
    const lName =
      user?.lastname?.at(0).toUpperCase() +
      user?.lastname?.slice(1).toLowerCase();

    return `${fName} ${lName}`;
  };

  const getUnreadMessageCount = (userId) => {
    const chat = allCurrentChats.find((chat) =>
      chat.members.map((m) => m._id).includes(userId),
    );

    if (
      chat?._id &&
      chat?.unreadMessagesCount &&
      chat?.lastMessage?.sender !== currentUser?._id
    ) {
      return (
        <div className="unread-message-counter">
          {" "}
          {chat.unreadMessagesCount}{" "}
        </div>
      );
    } else {
      return "";
    }
  };

  const getData = () => {
    if (searchKey === "") {
      return allCurrentChats;
    } else {
      return allUsers.filter((user) => {
        return `${user.firstname} ${user.lastname}`
          .toLowerCase()
          .includes(searchKey.toLowerCase());
      });
    }
  };

  useEffect(() => {
    socket.off("set-message-count").on("set-message-count", (message) => {
      const selectedChats = store.getState().userReducer.selectedChats;
      let allCurrentChats = store.getState().userReducer.allCurrentChats;

      const updatedChats = allCurrentChats.map((chat) => {
        if (chat._id === message.chatId) {
          const shouldIncrement =
            selectedChats?._id !== message.chatId &&
            message.sender !== currentUser?._id;
          return {
            ...chat,
            lastMessage: message,
            unreadMessagesCount: shouldIncrement
              ? (chat?.unreadMessagesCount || 0) + 1
              : chat?.unreadMessagesCount || 0,
          };
        }
        return chat;
      });

      const latestChat = updatedChats.find((chat) => chat._id === message.chatId);
      const otherChats = updatedChats.filter((chat) => chat._id !== message.chatId);
      allCurrentChats = latestChat ? [latestChat, ...otherChats] : updatedChats;

      dispatch(setAllCurrentChats(allCurrentChats));
    });

    return () => {
      socket.off("set-message-count");
    };
  }, [currentUser?._id, dispatch, socket]);

  return getData().map((obj) => {
    let user = obj;
    if (obj.members) {
      user = obj.members.find((m) => m._id !== currentUser?._id);
    }
    return (
      <div
        className="user-search-filter"
        onClick={() => openChat(user._id)}
        key={user._id}
      >
        <div
          className={isSelectedChat(user) ? "selected-user" : "filtered-user"}
        >
          {user.profilePic && (
            <div className="user-profile-pic">
              <img
                src={user.profilePic}
                alt="Profile Pic"
                className="user-profile-image"
                style={onlineUsers?.includes(user?._id) ? {border: '#22c55e 3px solid'} : {}}
              />
            </div>
          )}
          {!user.profilePic && (
            <div className="user-profile-pic" style={onlineUsers?.includes(user?._id) ? {border: '#22c55e 3px solid'} : {}} >
              {user.firstname?.at(0).toUpperCase() +
                user.lastname?.at(0).toUpperCase()}
            </div>
          )}
          <div className="filter-user-details">
            <div className="user-display-name">{getFullName(user)}</div>
            <div className="user-display-email">
              {getLastMessage(user._id) || user.email}
            </div>
          </div>
          <div className="read-time">
            <div className="last-message-timestamp">
              {getLastMessageTimeStamp(user._id)}
            </div>
            {getUnreadMessageCount(user._id)}
          </div>
          {!allCurrentChats.find((chat) =>
            chat.members.map((m) => m._id).includes(user._id),
          ) && (
            <div className="user-start-chat">
              <button
                className="user-start-chat-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  startNewChat(user._id)}}
              >
                Start Chat
              </button>
            </div>
          )}
        </div>
      </div>
    );
  });
};

export default UserList;
