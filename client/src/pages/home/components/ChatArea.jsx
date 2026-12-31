import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import "../styles/chatArea.css";
import { hideLoader, showLoader } from "../../../redux/loaderSlice";
import toast from "react-hot-toast";
import { createNewMessage, getAllMessages } from "../../apiCalls/message";
import { clearUnreadMessageCount } from "../../apiCalls/chat";
import moment from "moment";
import store from "./../../../redux/store";
import { setAllCurrentChats, setSelectedChats } from "../../../redux/userSlice";

const EmojiPicker = lazy(() => import("emoji-picker-react"));


const ChatArea = ({ socket, onlineUsers }) => {
  const dispatch = useDispatch();
  const { selectedChats, user } = useSelector(
    (state) => state.userReducer,
  );
  const selectedChatId = selectedChats?._id;
  const selectedChatMemberIds =
    selectedChats?.members?.map((member) => member._id) ?? [];
  const selectedChatMemberIdsKey = selectedChatMemberIds.join(",");
  const selectedUser = selectedChats?.members?.find(
    (u) => u?._id && u._id !== user?._id,
  );
  const [message, setMessage] = useState("");
  const [allMessages, setAllMessages] = useState([]);
  const [isTyping, setIsTyping] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [data, setData] = useState(null);
  const messageInputRef = useRef(null);

  const sendMessage = async (image) => {
    try {
      if (!selectedChats?._id || !user?._id || (!message.trim() && !image)) {
        toast.error("Select a chat and enter a message");
        return;
      }
      const newMessage = {
        chatId: selectedChats._id,
        sender: user._id,
        text: message.trim(),
        image
      };

      socket.emit("send-message", {
        ...newMessage,
        members: selectedChats.members.map((m) => m._id),
        read: false,
        createdAt: new Date().toISOString(),
      });
      await createNewMessage(newMessage);
      setShowEmojiPicker(false);
      setMessage("");

      if(messageInputRef.current) {
        messageInputRef.current.style.height = "48px";
      }
 
    } catch (error) {
      toast.error(error.message || "Failed to send message");
    }
  };

  const handleMessageChange = (e) => {

    setMessage(e.target.value);

    // Reset height
    e.target.style.height = "48px";

    // Grow with content, maximum 120px
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;

    // Show scrollbar only after 120px
    e.target.style.overflowY =
      e.target.scrollHeight > 120 ? "auto" : "hidden";

    socket.emit("user-typing", {
                    chatId: selectedChats._id,
                    members: selectedChats.members.map(m => m._id),
                    sender: user._id
                  }
                );
  }


  const handleMessageKeyDown = (e) => {
    if(e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage("");
    }
  };

  const formatTime = (time) => {
    const now = moment();
    const difference = now.diff(moment(time), "days");

    if (difference === 0) {
      return `${moment(time).format("hh:mm A")}`;
    } else if (difference === 1) {
      return `Yesterday ${moment(time).format("hh:mm A")}`;
    } else {
      return moment(time).format("MMM D, hh:mm A");
    }
  };

  const getMessages = useCallback(async () => {
    try {
      if (!selectedChatId) return;

      dispatch(showLoader());
      const response = await getAllMessages(selectedChatId);
      if (response.success) {
        setAllMessages(response.data);
      }else {
        toast.error(response.message)
      }
    } catch (error) {
      toast.error(error.message || "Failed to load messages");
     } finally {
        dispatch(hideLoader());
    }
  }, [dispatch, selectedChatId]);

  const clearUnreadMessages = useCallback(async () => {
    if (!selectedChatId) return;

    try {
      const memberIds = selectedChatMemberIdsKey
        ? selectedChatMemberIdsKey.split(",")
        : [];

      socket.emit("clear-unread-messages", {
        chatId: selectedChatId,
        members: memberIds,
      });

      const response = await clearUnreadMessageCount(selectedChatId);
      const updatedChat = response.data;

      if (response.success && updatedChat) {
        // use the latest allCurrentChats from the store to avoid
        // overwriting any recent ordering updates performed elsewhere
        const latestAllCurrentChats = store.getState().userReducer.allCurrentChats;
        const updatedChats = latestAllCurrentChats.map((chat) => {
          if (chat._id === selectedChatId) {
            return {
                ...chat,
                unreadMessagesCount: 0,
            };
          }
          return chat;
        });

        dispatch(setAllCurrentChats(updatedChats));
        setAllMessages((prevMsgs) =>
          prevMsgs.map((msg) => ({ ...msg, read: true })),
        );
      }
    } catch (error) {
      toast.error(error.message);
    }
  }, [dispatch, selectedChatId, selectedChatMemberIdsKey, socket]);

  const sendImage = (e) => {
    const file = e.target.files[0];
    const reader = new FileReader();

    reader.readAsDataURL(file);

    reader.onloadend = async () => {
      sendMessage(reader.result)
    }
  }

  const backTOUserList = () => {
    sessionStorage.removeItem("selectedChatId");
    dispatch(setSelectedChats(null));
  }

  const showIsOnlineHeader = () => {
    const isOnline = onlineUsers?.includes(selectedUser?._id);
    if (isOnline) {
      return 'Online';
    }
    if (selectedUser?.lastSeen) {
      return `last seen ${moment(selectedUser.lastSeen).format('hh:mm A')}`;
    }
    return 'Offline';
  };

  const hasLastMessage = Boolean(selectedChats?.lastMessage);
  const lastMessageSender = selectedChats?.lastMessage?.sender;

  useEffect(() => {
    const loadMessages = async () => {
      await getMessages();
    };

    loadMessages();
  }, [selectedChatId, getMessages]);

  useEffect(() => {
    if (!selectedChatId || !hasLastMessage || lastMessageSender === user?._id) {
      return;
    }

    const timerId = setTimeout(() => {
      clearUnreadMessages();
    }, 0);

    return () => {
      clearTimeout(timerId);
    };
  }, [
    selectedChatId,
    hasLastMessage,
    lastMessageSender,
    user?._id,
    clearUnreadMessages,
  ]);

  useEffect(() => {
    let typingTimerId;
    let clearUnreadTimerId;

    const handleReceiveMessage = (message) => {
      const currentSelectedChats = store.getState().userReducer.selectedChats;
      if (currentSelectedChats?._id === message.chatId) {
        setAllMessages((prevMsgs) => [...prevMsgs, message]);
      }

      if (
        currentSelectedChats?._id === message.chatId &&
        message.sender !== user?._id
      ) {
        clearTimeout(clearUnreadTimerId);
        clearUnreadTimerId = setTimeout(() => {
          clearUnreadMessages();
        }, 0);
      }
    };

    const handleMessagesCountCleared = (data) => {
      const allCurrentChats = store.getState().userReducer.allCurrentChats;
      const currentSelectedChats = store.getState().userReducer.selectedChats;

      if (currentSelectedChats?._id === data.chatId) {
        // Updating the unread msg count
        const updatedChats = allCurrentChats.map((chat) => {
          if (chat._id === data.chatId) {
            return {
              ...chat,
              unreadMessagesCount: 0,
            };
          }
          return chat;
        });
        dispatch(setAllCurrentChats(updatedChats));

        // Updating the read property in message object
        setAllMessages((prevMsgs) =>
          prevMsgs.map((msg) => ({ ...msg, read: true })),
        );
      }
    };

    const handleStartedTyping = (data) => {
      setData(data);
      if (selectedChatId === data.chatId && data.sender !== user?._id) {
        setIsTyping(true);
        clearTimeout(typingTimerId);
        typingTimerId = setTimeout(() => {
          setIsTyping(false);
        }, 2000);
      }
    };

    socket.on("receive-message", handleReceiveMessage);
    socket.on("messages-count-cleared", handleMessagesCountCleared);
    socket.on("started-typing", handleStartedTyping);

    return () => {
      clearTimeout(typingTimerId);
      clearTimeout(clearUnreadTimerId);
      socket.off("receive-message", handleReceiveMessage);
      socket.off("messages-count-cleared", handleMessagesCountCleared);
      socket.off("started-typing", handleStartedTyping);
    };
  }, [selectedChatId, clearUnreadMessages, dispatch, socket, user?._id]);

  useEffect(() => {
    const msgBoxContainer = document.getElementById("main-chat-box-container");
    if (msgBoxContainer) {
      msgBoxContainer.scrollTop = msgBoxContainer.scrollHeight;
    }
  }, [allMessages, isTyping]);

  return (
    <>
      {selectedChats && (
        <div className="app-chat-area">
          <div className="app-chat-area-header">
            <button className="mobile-back-btn" onClick={backTOUserList}>
                <i className="fa-solid fa-arrow-left"></i>
            </button>
            <div className="chat-profile">            
              {selectedUser?.profilePic ?
              <div className="user-profile-pic">
                <img
                  src={selectedUser?.profilePic}
                  alt="Profile Pic"
                  className="chat-user-image"
                  
                />
              </div> :
              
              (
                <div className="user-profile-pic" >
                  {selectedUser.firstname?.at(0).toUpperCase() +
                    selectedUser.lastname?.at(0).toUpperCase()}
                </div>
              )}
            </div>

              <div>
                {`${selectedUser.firstname || ""} ${selectedUser.lastname || ""}`.trim()}
                <div className="show-is-online">
                  {showIsOnlineHeader()}
                </div>
              </div>  
          
          </div>

          <div id="main-chat-box-container" className="main-chat-area">
            {allMessages.map((msg) => {
              const isCurrentUserSender = msg.sender === user._id;
              return (
                <div className="message-container" key={msg._id}>
                  <div
                    className={
                      isCurrentUserSender ? "send-message" : "received-message"
                    }
                  >
                    <div>{msg.text}</div>
                    <div>{msg.image && <img src={msg.image} alt="image" height={120} width={120} />}</div>
                  </div>
                  <div
                    className={`message-timestamp ${isCurrentUserSender ? "send-time" : "received-time"}`}
                  >
                    {formatTime(msg.createdAt)}{" "}
                    {msg.sender === user._id &&
                      (msg.read ? (
                        <i className="fa-solid fa-check-double read-icon"></i>
                      ) : (
                        <i className="fa-solid fa-check-double sent-icon"></i>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="typing-indicator">
            {isTyping && selectedChats?.members.map(m => m._id).includes(data.sender) && <i>typing...</i>}
            </div>

          <div className="send-message-div">
            <div className="message-input-container">

              <div className="emoji-picker" style={{width:'100%', display:'flex', padding:'0px, 20px', justifyContent:'right', marginTop:'-20px' }}>
                {showEmojiPicker && (
                  <Suspense fallback={null}>
                    <EmojiPicker style={{width:'300px', height:'30px'}} onEmojiClick={(e) => setMessage((prev) => prev + e.emoji)} />
                  </Suspense>
                )}
              </div>
              <textarea
                ref={messageInputRef}
                className="send-message-input"
                placeholder="Type a message"
                value={message}
                rows={1}
                onChange={handleMessageChange}
                onKeyDown={handleMessageKeyDown}
              />
              <label htmlFor="file">
                <i className="fa-regular fa-image send-image-btn"></i>
                <input type="file" 
                  id="file"
                  accept="image/jpg, image/jpeg, image/png, image/gif"
                  style={{display:'none'}}
                  onChange={sendImage}
                />
              </label>
              <button
                onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                className="fa-regular fa-face-smile send-emoji-btn"
              ></button>
              <button
                onClick={() => sendMessage('')}
                className="fa fa-paper-plane send-message-btn"
              ></button>
            
            </div>
            
          </div>
        </div>
      )}
    </>
  );
};

export default ChatArea;
