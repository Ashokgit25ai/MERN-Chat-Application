import { lazy, Suspense } from "react"
import {BrowserRouter, Routes, Route} from "react-router-dom"
import { Toaster } from 'react-hot-toast'
import ProtectedRoute from './components/ProtectedRoute'
import Loader from './redux/components/Loader'
import { useSelector } from 'react-redux'

const Home = lazy(() => import('./pages/home'))
const Login = lazy(() => import('./pages/login'))
const Signup = lazy(() => import('./pages/signup'))
const Profile = lazy(() => import('./pages/Profile/Profile'))


const App = () => {
  const { loader } = useSelector(state => state.loaderReducer)
  return (
          <div>
            <Toaster position="top-center" reverseOrder={true} />
            {loader && <Loader />}
            <BrowserRouter>
              <Suspense fallback={<Loader />}>
                <Routes>
                  <Route path='/' element={
                    <ProtectedRoute>
                      <Home />
                    </ProtectedRoute>}>
                  </Route>
                  <Route path='/profile' element={
                    <ProtectedRoute>
                      <Profile />
                    </ProtectedRoute>}>
                  </Route>
                  <Route path='/login' element={<Login />}></Route>
                  <Route path='/signup' element={<Signup />}></Route>
                </Routes>
              </Suspense>
            </BrowserRouter>
          </div>
          )
}

export default App
