import { lazy, Suspense, useEffect, useState } from 'react'
import Header from './components/Header'
import Sidebar from './components/Sidebar'
import { io } from 'socket.io-client'
import { useSelector, useDispatch } from 'react-redux'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { setSelectedChats } from '../../redux/userSlice'

const ChatArea = lazy(() => import('./components/ChatArea'))

const socket = io({ autoConnect: false })
const Index = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { selectedChats, user } = useSelector(state => state.userReducer);
  const [onlineUsers, setOnlineUsers] = useState([]);

  useEffect(() => {
    if (!user?._id) return;

    const token = localStorage.getItem('token');
    if (!token) {
      navigate('/login');
      return;
    }

    const handleConnect = () => {
      socket.emit('join-room');
      socket.emit('user-login');
    };

    const handleConnectError = (error) => {
      const message = error?.message || 'Socket connection failed';
      if (message.startsWith('Authentication error')) {
        toast.error('Session expired. Please login again.');
        socket.disconnect();
        localStorage.removeItem('token');
        sessionStorage.removeItem('selectedChatId');
        navigate('/login');
      } else {
        toast.error('Real-time connection failed. Retrying...');
      }
    };

    socket.on('connect', handleConnect);
    socket.on('connect_error', handleConnectError);

    socket.auth = { token };
    if (socket.connected) {
      handleConnect();
    } else {
      socket.connect();
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('connect_error', handleConnectError);
      socket.disconnect();
    };
  }, [user?._id, navigate]);

  useEffect(() => {
    if (!user) return;

    socket.off('online-user').on('online-user', (onlineUserIds) => {
      setOnlineUsers(onlineUserIds);
    });

    socket.off('user-offline').on('user-offline', (data) => {
      const onlineUserIds = data.onlineUsers;
      setOnlineUsers(onlineUserIds);

      const currentSelectedChats = selectedChats;
      if (currentSelectedChats && data?.userId) {
        const updatedSelectedChats = {
          ...currentSelectedChats,
          members: currentSelectedChats.members.map((member) =>
            member._id === data.userId
              ? { ...member, lastSeen: data.lastSeen }
              : member,
          ),
        };
        dispatch(setSelectedChats(updatedSelectedChats));
      }
    });

    return () => {
      socket.off('online-user');
      socket.off('user-offline');
    };
  }, [user, selectedChats, dispatch]);

  return (
    <div className='home-page'>
      <Header socket={socket}/>
      <div className={`main-content ${selectedChats ? "chat-selected" : ""}`}>
        <Sidebar socket={socket} onlineUsers={onlineUsers}/>
        {selectedChats && (
          <Suspense fallback={null}>
            <ChatArea className="chat-area" socket={socket} onlineUsers={onlineUsers}/>
          </Suspense>
        )}
      </div> 
    </div>
  )
}

export default Index;
